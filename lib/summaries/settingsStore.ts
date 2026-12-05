import { create } from 'zustand'
import { persist } from 'zustand/middleware'

import { Storage } from '@lib/constants/storageKeys'
import { createMMKVStorage } from '@lib/storage/MMKV'

export const defaultSummarizerPrompt =
    'Summarize this conversation as factual memory for continuing it. Preserve important events, decisions, relationships, names, unresolved questions, and relevant details. When earlier summaries precede conversation messages, use them as background and summarize only the subsequent messages without repeating the background. Do not invent information. Infer image contents only from the surrounding text. Return only the summary.'

export const defaultConsolidationPrompt =
    'Combine the supplied summaries into one concise factual memory for continuing the conversation. Preserve important events, decisions, relationships, names, unresolved questions, and relevant details. Remove repetition without inventing information. Return only the combined summary.'

export type SummarySettings = {
    enabled: boolean
    autoContinueDrafts: boolean
    autoGenerate: boolean
    autoMinHistory: number
    autoMaxCoverage: number
    consolidateSummaries: boolean
    consolidationThreshold: number
    autoThreshold: number
    maxOutputTokens: number
    warnOnSourceChanges: boolean
    prompt: string
    consolidationPrompt: string
}

export const useSummarySettingsStore = create<
    SummarySettings & {
        update: (changes: Partial<SummarySettings>) => void
    }
>()(
    persist(
        (set) => ({
            enabled: true,
            autoContinueDrafts: false,
            autoGenerate: false,
            autoThreshold: 80,
            autoMinHistory: 10,
            autoMaxCoverage: 50,
            consolidateSummaries: false,
            consolidationThreshold: 50,
            maxOutputTokens: 1024,
            warnOnSourceChanges: true,
            prompt: defaultSummarizerPrompt,
            consolidationPrompt: defaultConsolidationPrompt,
            update: (changes) => set(changes),
        }),
        { name: Storage.SummarySettings, storage: createMMKVStorage() }
    )
)
