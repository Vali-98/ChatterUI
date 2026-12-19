import type { ChatSummary } from '@db/schema'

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
