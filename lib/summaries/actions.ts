import type { ContextItem, MessageMetadata } from '@lib/engine/DataSources/types'
import { Chats, type ChatMessage } from '@lib/state/chat'
import { assertChatEditable } from '@lib/state/chat/access'

import { selectCompressionPlan } from './compression'
import {
    acceptSummary,
    createConsolidationDraft,
    createSummaryDraft,
    getSummary,
    resetConsolidationDraft,
    resetSummaryDraft,
    summaryInputList,
    summaryList,
    updateSummary,
    deleteSummary as deleteSummaryRow,
} from './db'
import { usableSummariesBefore } from './history'
import { useSummarySettingsStore } from './settingsStore'

const assertSummaryEditable = (id: number) => {
    const summary = getSummary(id)
    if (!summary) throw new Error('Summary no longer exists')
    assertChatEditable(summary.chat_id)
}

export const saveSummary = (id: number, content: string) => {
    assertSummaryEditable(id)
    acceptSummary(id, { content })
}

export const deleteSummary = (id: number) => {
    assertSummaryEditable(id)
    deleteSummaryRow(id)
}

export type SummaryOptions = {
    summaryId?: number
    sourceRange?: { startEntryId: number; endEntryId: number }
    minimumTokens?: number
}

export type AutomaticSummaryPlan =
    | ({ kind: 'history' } & SummaryOptions)
    | { kind: 'consolidation'; summaryIds: number[] }
    | { kind: 'continue'; summaryId: number }

export function planAutomaticSummary(
    chatId: number,
    context: { capacity: number; total: number; items: MessageMetadata[] },
    cutoff: number | undefined
): AutomaticSummaryPlan | undefined {
    const settings = useSummarySettingsStore.getState()
    if (
        !settings.enabled ||
        !settings.autoGenerate ||
        context.capacity <= 0 ||
        context.total < (context.capacity * settings.autoThreshold) / 100
    )
        return
    const summaries = summaryList(chatId).all()
    const draft = summaries.find((summary) => summary.status === 'draft')
    if (draft) {
        if (
            settings.autoContinueDrafts &&
            !draft.source_changed &&
            !draft.notice_dismissed &&
            draft.content.trim() &&
            draft.error?.reason === 'output_limit'
        )
            return { kind: 'continue', summaryId: draft.id }
        return
    }
    const plan = selectCompressionPlan(
        context.items.map((item) => ({
            id: item.replacement?.id ?? item.id,
            kind: item.replacement ? 'summary' : 'message',
            position: item.id,
            isUser: item.role === 'user',
            tokens: item.tokens,
        })),
        summaries,
        {
            capacity: context.capacity,
            cutoff,
            minimumPercent: settings.autoMinHistory,
            maximumCoveragePercent: settings.autoMaxCoverage,
            consolidate: settings.consolidateSummaries,
            consolidationThresholdPercent: settings.consolidationThreshold,
        }
    )
    if (!plan) return
    return plan.kind === 'history'
        ? {
              kind: 'history',
              sourceRange: plan,
              minimumTokens: (context.capacity * settings.autoMinHistory) / 100,
          }
        : { kind: 'consolidation', summaryIds: plan.summaryIds }
}

function summaryPreparation(chatId: number, cutoff: number | undefined, summaryId?: number) {
    const settings = { ...useSummarySettingsStore.getState() }
    if (!settings.enabled) throw new Error('Summaries are disabled')
    const existing = summaryId === undefined ? undefined : getSummary(summaryId)
    if (summaryId !== undefined && !existing) throw new Error('Summary no longer exists')
    if (existing && existing.chat_id !== chatId) throw new Error('Summary belongs to another chat')
    const summaries = summaryList(chatId).all()
    if (summaries.some((summary) => summary.status === 'draft' && summary.id !== existing?.id))
        throw new Error('Resolve the unfinished summary first')
    if (cutoff === undefined) throw new Error('Not enough eligible history to summarize')
    const excluded = [existing?.id, existing?.replaces_id].filter((id): id is number => id != null)
    const accepted = usableSummariesBefore(
        cutoff,
        summaries.filter((summary) => !excluded.includes(summary.id))
    )
    return { chatId, settings, existing, excluded, accepted, cutoff }
}

export function prepareSummary(
    chatId: number,
    cutoff: number | undefined,
    options: SummaryOptions = {}
) {
    const base = summaryPreparation(chatId, cutoff, options.summaryId)
    const range =
        options.sourceRange ??
        (base.existing
            ? {
                  startEntryId: base.existing.start_entry_id,
                  endEntryId: base.existing.end_entry_id,
              }
            : undefined)
    const selected: { id: number; is_user: boolean }[] = []
    let before = Math.min(base.cutoff, range?.endEntryId ?? base.cutoff) + 1
    while (true) {
        const page = Chats.db.query.historyHints(chatId, {
            beforeId: before,
            throughId: base.cutoff,
            fromId: range?.startEntryId,
            limit: 128,
            excludeRanges: base.accepted.map((summary) => ({
                start_entry_id: summary.start_entry_id,
                end_entry_id: summary.end_entry_id,
            })),
        })
        selected.unshift(...[...page].reverse())
        if (page.length < 128) break
        before = page.at(-1)!.id
    }
    const first = selected[0]
    if (!first) throw new Error('No uncovered history to summarize')
    const boundary = base.accepted.find(
        (summary) => summary.start_entry_id > first.id
    )?.start_entry_id
    const contiguous = selected.filter((item) => boundary === undefined || item.id < boundary)
    return {
        ...base,
        prefix: '',
        minimumTokens: options.minimumTokens,
        range: { startEntryId: first.id, endEntryId: contiguous.at(-1)!.id },
        consolidation: undefined,
    }
}

export function prepareConsolidation(
    chatId: number,
    cutoff: number | undefined,
    ids: number[],
    summaryId?: number
) {
    const base = summaryPreparation(chatId, cutoff, summaryId)
    const consolidation = ids.map((id) => {
        const summary = getSummary(id)
        if (!summary || summary.chat_id !== chatId || summary.end_entry_id > base.cutoff)
            throw new Error('Invalid source summary')
        return summary
    })
    return { ...base, prefix: '', range: undefined, minimumTokens: undefined, consolidation }
}

export type PreparedSummary =
    ReturnType<typeof prepareSummary> | ReturnType<typeof prepareConsolidation>

export function prepareSummaryContinuation(
    chatId: number,
    cutoff: number | undefined,
    summaryId: number,
    draftContent?: string
): PreparedSummary {
    const existing = getSummary(summaryId)
    if (!existing || existing.status !== 'draft' || existing.source_changed)
        throw new Error('This draft must be regenerated')
    if (existing.end_entry_id > (cutoff ?? -1))
        throw new Error('Draft now covers protected recent history')
    const prepared =
        existing.kind === 'consolidation'
            ? prepareConsolidation(
                  chatId,
                  cutoff,
                  summaryInputList(summaryId)
                      .all()
                      .map((summary) => summary.id),
                  summaryId
              )
            : prepareSummary(chatId, cutoff, { summaryId })
    return { ...prepared, prefix: draftContent ?? existing.content }
}

export function prepareSummaryWithLatestHistory(
    chatId: number,
    cutoff: number | undefined,
    summaryId: number
) {
    const existing = getSummary(summaryId)
    if (!existing || existing.status !== 'draft' || existing.kind !== 'history')
        throw new Error('Only unfinished history summaries can use newer history')
    return prepareSummary(chatId, cutoff, {
        summaryId,
        sourceRange: {
            startEntryId: existing.start_entry_id,
            endEntryId: cutoff ?? existing.end_entry_id,
        },
    })
}

// Only material included in the prompt becomes coverage; earlier summaries remain background.
export function startSummaryDraft(prepared: PreparedSummary, included: ContextItem[]) {
    const { chatId, existing, consolidation } = prepared
    if (consolidation) {
        const sources = consolidation.filter((source) =>
            included.some((item) => item.replacement?.id === source.id)
        )
        if (sources.length < 2) throw new Error('At least two summaries must fit the context')
        const ids = sources.map((source) => source.id)
        const draft =
            existing?.status === 'draft'
                ? resetConsolidationDraft(existing.id, ids)
                : createConsolidationDraft(chatId, ids, existing?.id)
        return { draft, sourceTokens: included.reduce((sum, item) => sum + item.tokens, 0) }
    }
    const covered = included.filter((item) => !item.replacement)
    const sourceTokens = covered.reduce((sum, item) => sum + item.tokens, 0)
    if (!covered.length || sourceTokens < (prepared.minimumTokens ?? 0))
        throw new Error('Not enough source material fitted the request')
    if (prepared.minimumTokens !== undefined && covered.at(-1)?.role === 'user')
        throw new Error('Automatic summaries must end at an assistant response')
    const ids = covered.map((item) => item.id)
    const sources = (
        Chats.db.live
            .historyPage(chatId, { entryIds: ids, limit: ids.length })
            .sync() as ChatMessage[]
    ).sort((a, b) => a.id - b.id)
    const draft =
        existing?.status === 'draft'
            ? resetSummaryDraft(existing.id, sources)
            : createSummaryDraft(chatId, sources, existing?.id)
    return { draft, sourceTokens }
}

export function continueSummaryDraft(prepared: PreparedSummary, included: ContextItem[]) {
    const existing = prepared.existing!
    const covered = prepared.consolidation ? included : included.filter((item) => !item.replacement)
    if (prepared.consolidation) {
        if (
            covered.length !== prepared.consolidation.length ||
            prepared.consolidation.some(
                (source) => !covered.some((item) => item.replacement?.id === source.id)
            )
        )
            throw new Error('The original consolidation sources no longer fit; regenerate it')
    } else if (
        !covered.length ||
        covered[0].id !== existing.start_entry_id ||
        covered.at(-1)!.id !== existing.end_entry_id
    )
        throw new Error('The original draft range no longer fits; regenerate it')
    return { draft: existing, sourceTokens: covered.reduce((sum, item) => sum + item.tokens, 0) }
}

export function finishSummary(id: number, content: string) {
    updateSummary(id, { content })
    if (!getSummary(id)?.source_changed) acceptSummary(id, { requireUnchanged: true })
}
