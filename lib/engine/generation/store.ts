import { create } from 'zustand'

import { AppSettings } from '@lib/constants/appSettings'
import { useAppModeStore } from '@lib/state/appMode'
import { mmkv } from '@lib/storage/mmkv'

import type { ContextStats } from './contextBuilder'
import { useLocalModelResourceState } from '../local/operations'

export type Generation = {
    chatId: number
    mode: 'local' | 'remote'
    controller: AbortController
    stage: 'preparing' | 'summarizing' | 'generating' | 'saving' | 'title'
    swipeId?: number
    text: string
    reasoning: string
    summaryId?: number
    summaryController?: AbortController
    context?: ContextStats
}

type GenerationQueue = {
    generations: Record<number, Generation>
    start: (chatId: number) => Generation | undefined
    update: (generation: Generation, changes: Partial<Generation>) => void
    cancel: (chatId: number) => void
    cancelSummary: (chatId: number) => void
    finish: (generation: Generation) => void
}

export const useGenerationQueue = create<GenerationQueue>((set, get) => ({
    generations: {},
    start: (chatId) => {
        const { generations } = get()
        const mode = useAppModeStore.getState().appMode
        if (
            generations[chatId] ||
            (mode === 'local' && useLocalModelResourceState.getState().operations > 0) ||
            ((mode === 'local' || mmkv.getBoolean(AppSettings.ConcurrentGenerations) === false) &&
                Object.keys(generations).length > 0)
        )
            return
        const generation: Generation = {
            chatId,
            mode,
            controller: new AbortController(),
            stage: 'preparing',
            text: '',
            reasoning: '',
        }
        set({ generations: { ...generations, [chatId]: generation } })
        return generation
    },
    update: (generation, changes) =>
        set((state) => {
            const current = state.generations[generation.chatId]
            return {
                generations: {
                    ...state.generations,
                    [generation.chatId]: { ...current, ...changes },
                },
            }
        }),
    cancel: (chatId) => get().generations[chatId]?.controller.abort(),
    cancelSummary: (chatId) => get().generations[chatId]?.summaryController?.abort(),
    finish: (generation) => {
        set((state) => {
            const generations = { ...state.generations }
            delete generations[generation.chatId]
            return { generations }
        })
    },
}))
