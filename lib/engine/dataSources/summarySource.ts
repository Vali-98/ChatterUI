import type { ChatSummary } from '@db/schema'
import { Chats } from '@lib/state/chat'
import { summaryList } from '@lib/summaries/db'
import { usableSummariesBefore } from '@lib/summaries/history'

import type { ContextReplacement, ReplacementDataSource } from './types'

export const summaryReplacement = (summary: ChatSummary): ContextReplacement => {
    const content = `[Summary of earlier conversation]\n${summary.content}`
    const stats = Chats.db.query.historyStats(summary.chat_id, {
        fromId: summary.start_entry_id,
        throughId: summary.end_entry_id,
    })
    return {
        id: summary.id,
        source: 'summaries',
        startEntryId: summary.start_entry_id,
        endEntryId: summary.end_entry_id,
        content,
        tokenLength: Math.ceil(content.length / 4),
        summarizedMessages: stats.messageCount,
        rawHistory: stats.tokens,
    }
}

export const createSummaryDataSource = (
    chatId: number,
    cutoff: number | undefined,
    excludeIds: number[] = []
): ReplacementDataSource => ({
    type: 'replace',
    name: 'summaries',
    retrieve: () =>
        usableSummariesBefore(
            cutoff,
            summaryList(chatId)
                .all()
                .filter((summary) => !excludeIds.includes(summary.id))
        ).map((summary) => summaryReplacement(summary)),
})

export const createSummaryBackgroundSource = (
    chatId: number,
    cutoff: number | undefined,
    excludeIds: number[] = []
): ReplacementDataSource => {
    const source = createSummaryDataSource(chatId, cutoff, excludeIds)
    return {
        ...source,
        retrieve: () =>
            source.retrieve().map((replacement) => {
                const content = replacement.content.replace(
                    '[Summary of earlier conversation]',
                    '[Earlier summary; background only]'
                )
                return { ...replacement, content, tokenLength: Math.ceil(content.length / 4) }
            }),
    }
}
