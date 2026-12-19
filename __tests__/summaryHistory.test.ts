import type { ChatSummary } from '../db/schema'
import { usableSummariesBefore } from '../lib/summaries/history'

const summary = (
    id: number,
    start: number,
    end: number,
    changes: Partial<ChatSummary> = {}
): ChatSummary => ({
    id,
    chat_id: 1,
    kind: 'history',
    content: `memory ${id}`,
    status: 'accepted',
    enabled: true,
    source_changed: false,
    notice_dismissed: false,
    start_entry_id: start,
    end_entry_id: end,
    eligible_end_id: end,
    attempt_count: 1,
    replaces_id: null,
    error: null,
    created_at: 0,
    ...changes,
})

test('only nonempty accepted summaries within the cutoff are usable', () => {
    const accepted = summary(1, 1, 3)
    const records = [
        accepted,
        summary(2, 4, 5, { status: 'draft' }),
        summary(3, 4, 5, { status: 'replaced' }),
        summary(4, 4, 5, { status: 'discarded' }),
        summary(5, 4, 5, { content: '  ' }),
        summary(6, 6, 7),
    ]
    expect(usableSummariesBefore(5, records)).toEqual([accepted])
    expect(usableSummariesBefore(undefined, records)).toEqual([])
})

test('newest overlapping summary wins and independent ranges stay chronological', () => {
    const oldest = summary(1, 1, 3)
    const replacement = summary(2, 2, 4)
    const later = summary(3, 6, 8)
    expect(usableSummariesBefore(8, [later, oldest, replacement])).toEqual([replacement, later])
})

test('a source-change warning does not silently remove accepted memory from context', () => {
    const changed = summary(1, 1, 3, { source_changed: true })
    expect(usableSummariesBefore(3, [changed])).toEqual([changed])
})
