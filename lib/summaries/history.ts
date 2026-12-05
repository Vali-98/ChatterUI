import type { ChatSummary } from '@db/schema'
import type { ChatMessage } from '@lib/state/chat/types'

// The newest eligible endpoint is the second-latest assistant response, inclusive.
export const summaryCutoff = (messages: ChatMessage[]) =>
    messages
        .filter(
            (message) =>
                !message.is_user &&
                message.swipes.some((swipe) => swipe.active && swipe.swipe.trim())
        )
        .at(-2)?.id

export const usableSummaries = (messages: ChatMessage[], summaries: ChatSummary[]) => {
    return usableSummariesBefore(summaryCutoff(messages), summaries)
}

export const usableSummariesBefore = (cutoff: number | undefined, summaries: ChatSummary[]) => {
    if (cutoff === undefined) return []
    // Resolve overlapping accepted ranges in favor of the newest summary.
    const selected: ChatSummary[] = []
    for (const summary of [...summaries].sort((a, b) => b.id - a.id)) {
        if (
            summary.status !== 'accepted' ||
            !summary.content.trim() ||
            summary.end_entry_id > cutoff
        )
            continue
        if (
            selected.some(
                (other) =>
                    summary.start_entry_id <= other.end_entry_id &&
                    summary.end_entry_id >= other.start_entry_id
            )
        )
            continue
        selected.push(summary)
    }
    return selected.sort((a, b) => a.start_entry_id - b.start_entry_id)
}

export const selectSummarySources = (
    messages: ChatMessage[],
    summaries: ChatSummary[],
    replacesId?: number,
    extendRange = false,
    range?: { startEntryId: number; endEntryId: number }
) => {
    const cutoff = summaryCutoff(messages)
    if (cutoff === undefined) return []
    const replacement = summaries.find((item) => item.id === replacesId)
    const used = usableSummaries(
        messages,
        summaries.filter((item) => item.id !== replacesId && item.id !== replacement?.replaces_id)
    )
    const eligible = messages.filter(
        (message) =>
            message.id <= cutoff &&
            (!range || (message.id >= range.startEntryId && message.id <= range.endEntryId)) &&
            (!replacement ||
                (message.id >= replacement.start_entry_id &&
                    (extendRange || message.id <= replacement.end_entry_id)))
    )
    const selected: ChatMessage[] = []
    for (const message of eligible) {
        const covered = used.some(
            (item) => message.id >= item.start_entry_id && message.id <= item.end_entry_id
        )
        if (covered && selected.length) break
        if (!covered) selected.push(message)
    }
    return selected
}

export const summaryTranscript = (messages: ChatMessage[]) =>
    messages
        .map((message) => {
            const text = message.swipes.find((swipe) => swipe.active)?.swipe ?? ''
            return `${message.is_user ? 'User' : 'Assistant'} (${message.name}): ${text}`
        })
        .join('\n\n')
