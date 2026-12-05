import { createDatabaseQueryObserver } from '@lib/queries/databaseQuery'
import { loadMessageMetadata, loadMessages } from '@lib/state/chat/db'
import {
    finishSummary,
    prepareSummary,
    prepareSummaryContinuation,
    prepareConsolidation,
    prepareSummaryWithLatestHistory,
    startSummaryDraft,
    continueSummaryDraft,
    type PreparedSummary,
    type SummaryOptions,
} from '@lib/summaries/actions'
import { getSummary, summaryIdentity, summaryInputList, updateSummary } from '@lib/summaries/db'

import { createRequestSource } from '../../DataSources/requestSource'
import { createSummaryBackgroundSource, summaryReplacement } from '../../DataSources/summarySource'
import type { ContextItem } from '../../DataSources/types'
import { buildContext } from '../contextBuilder'
import type { GenerationFields } from '../fields'
import { executeGeneration, continueGeneration } from '../request'
import { useGenerationQueue, type Generation } from '../store'

export function generateSummary(
    operation: Generation,
    fields: GenerationFields,
    options: SummaryOptions = {}
) {
    const prepared = prepareSummary(operation.chatId, fields.summaryCutoff, options)
    return runSummary(operation, fields, prepared, startSummaryDraft)
}

export function continueSummary(
    operation: Generation,
    fields: GenerationFields,
    summaryId: number,
    draftContent?: string
) {
    const prepared = prepareSummaryContinuation(
        operation.chatId,
        fields.summaryCutoff,
        summaryId,
        draftContent
    )
    return runSummary(operation, fields, prepared, continueSummaryDraft)
}

export function consolidateSummaries(
    operation: Generation,
    fields: GenerationFields,
    ids: number[],
    summaryId?: number
) {
    const prepared = prepareConsolidation(operation.chatId, fields.summaryCutoff, ids, summaryId)
    return runSummary(operation, fields, prepared, startSummaryDraft)
}

export function regenerateSummary(
    operation: Generation,
    fields: GenerationFields,
    summaryId: number
) {
    const summary = getSummary(summaryId)
    if (!summary) throw new Error('Summary no longer exists')
    if (summary.kind === 'consolidation')
        return consolidateSummaries(
            operation,
            fields,
            summaryInputList(summaryId)
                .all()
                .map((source) => source.id),
            summaryId
        )
    return generateSummary(operation, fields, { summaryId })
}

export function regenerateSummaryWithLatestHistory(
    operation: Generation,
    fields: GenerationFields,
    summaryId: number
) {
    const prepared = prepareSummaryWithLatestHistory(
        operation.chatId,
        fields.summaryCutoff,
        summaryId
    )
    return runSummary(operation, fields, prepared, startSummaryDraft)
}

async function obtainSummaryFields(
    common: GenerationFields,
    prepared: PreparedSummary
): Promise<GenerationFields> {
    const fields: GenerationFields = {
        ...common,
        ...(common.mode === 'local' ? { local: { ...common.local, saveKV: false } } : {}),
        overrides: [],
        messages: undefined,
        loadMetadata: undefined,
        loadMessages: undefined,
        instruct: {
            ...common.instruct,
            examples: false,
            hide_think_tags: true,
            send_images: false,
            send_audio: false,
        },
        samplers: { ...common.samplers, genamt: prepared.settings.maxOutputTokens },
        maxLength: Math.max(0, common.maxContext - prepared.settings.maxOutputTokens),
        dataSources: [],
    }
    fields.dataSources.push(
        await createRequestSource(
            fields,
            'summary_instruction',
            prepared.consolidation
                ? prepared.settings.consolidationPrompt
                : prepared.settings.prompt,
            'before_system'
        )
    )
    if (prepared.prefix)
        fields.dataSources.push(
            await createRequestSource(
                fields,
                'summary_draft',
                prepared.prefix,
                'afterLast',
                'assistant'
            )
        )
    if (prepared.consolidation)
        fields.messages = prepared.consolidation.map((summary) => {
            const replacement = summaryReplacement(summary)
            return {
                id: replacement.endEntryId,
                role: 'user',
                content: replacement.content,
                tokens: replacement.tokenLength,
                replacement,
            }
        })
    else {
        const range = prepared.range!
        fields.dataSources.push(
            createSummaryBackgroundSource(
                prepared.chatId,
                range.startEntryId - 1,
                prepared.excluded
            )
        )
        fields.loadMetadata = async (beforeId, ranges) =>
            loadMessageMetadata(prepared.chatId, {
                fromId: range.startEntryId,
                throughId: range.endEntryId,
                beforeId: Number.isFinite(beforeId) ? beforeId : undefined,
                limit: 128,
                excludeRanges: ranges.map(({ startEntryId, endEntryId }) => ({
                    start_entry_id: startEntryId,
                    end_entry_id: endEntryId,
                })),
            })
        fields.loadMessages = async (ids) => loadMessages(prepared.chatId, ids)
    }
    return fields
}

async function runSummary(
    operation: Generation,
    common: GenerationFields,
    prepared: PreparedSummary,
    beginDraft: (
        prepared: PreparedSummary,
        included: ContextItem[]
    ) => ReturnType<typeof startSummaryDraft>
) {
    const controller = new AbortController()
    const abort = () => controller.abort()
    operation.controller.signal.addEventListener('abort', abort)
    if (operation.controller.signal.aborted) abort()
    useGenerationQueue
        .getState()
        .update(operation, { stage: 'summarizing', summaryController: controller })
    let draftId: number | undefined
    let content = prepared.prefix
    let finishReason = ''
    let unsubscribe: (() => void) | undefined
    try {
        controller.signal.throwIfAborted()
        const fields = await obtainSummaryFields(common, prepared)
        const context = await buildContext(fields)
        controller.signal.throwIfAborted()
        const started = beginDraft(prepared, context.included)
        draftId = started.draft.id
        updateSummary(draftId, { content, error: null, notice_dismissed: false })
        useGenerationQueue.getState().update(operation, { summaryId: draftId })
        const observer = createDatabaseQueryObserver(summaryIdentity(draftId), {
            watch: [{ table: 'chat_summaries', rowId: draftId }],
        })
        unsubscribe = observer.subscribe(() => {
            if (!getSummary(started.draft.id)) controller.abort()
        })
        const execute = prepared.prefix ? continueGeneration : executeGeneration
        await execute(fields, {
            prompt: context.prompt,
            signal: controller.signal,
            onData: (output) => {
                if (output.type === 'text') content += output.content
            },
            onFinishReason: (reason) => {
                finishReason = reason
            },
            onComplete: async () => {
                useGenerationQueue.getState().update(operation, { stage: 'saving' })
                if (['length', 'max_tokens', 'model_length'].includes(finishReason))
                    throw new Error('Output limit reached; continue or edit the draft')
                if (!content.slice(prepared.prefix.length).trim())
                    throw new Error('Summary returned no text')
                if ((await fields.tokenizer(content)) >= started.sourceTokens)
                    throw new Error('Summary did not reduce its source size')
                finishSummary(started.draft.id, content)
            },
        })
    } catch (error) {
        if (draftId !== undefined)
            updateSummary(draftId, {
                content,
                error: {
                    reason: controller.signal.aborted
                        ? 'cancelled'
                        : ['length', 'max_tokens', 'model_length'].includes(finishReason)
                          ? 'output_limit'
                          : 'failed',
                    message: String(error instanceof Error ? error.message : error),
                },
            })
        if (!controller.signal.aborted) throw error
    } finally {
        unsubscribe?.()
        operation.controller.signal.removeEventListener('abort', abort)
        useGenerationQueue
            .getState()
            .update(operation, { summaryId: undefined, summaryController: undefined })
    }
}
