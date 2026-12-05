import { create } from 'zustand'

import { AppSettings } from '@lib/constants/appSettings'
import { useAppModeStore } from '@lib/state/AppMode'
import { acquireChatLease, releaseChatLease, useChatAccessState } from '@lib/state/chat/access'
import { mmkv } from '@lib/storage/MMKV'

import type { ContextStats } from './contextBuilder'
import { useLocalModelResourceState } from '../Local/operations'

export type Generation = {
    chatId: number
    mode: 'local' | 'remote'
    controller: AbortController
    mutationToken: symbol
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
    reserve: (chatId: number) => Generation | undefined
    update: (generation: Generation, changes: Partial<Generation>) => void
    cancel: (chatId: number) => void
    cancelSummary: (chatId: number) => void
    finish: (generation: Generation) => void
}

export const useGenerationQueue = create<GenerationQueue>((set, get) => ({
    generations: {},
    reserve: (chatId) => {
        const { generations } = get()
        const mode = useAppModeStore.getState().appMode
        if (
            generations[chatId] ||
            useChatAccessState.getState().leases[chatId] ||
            (mode === 'local' && useLocalModelResourceState.getState().operations > 0) ||
            ((mode === 'local' || mmkv.getBoolean(AppSettings.ConcurrentGenerations) === false) &&
                Object.keys(generations).length > 0)
        )
            return
        const generation: Generation = {
            chatId,
            mode,
            controller: new AbortController(),
            mutationToken: acquireChatLease(chatId),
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
        releaseChatLease(generation.chatId, generation.mutationToken)
        set((state) => {
            const generations = { ...state.generations }
            delete generations[generation.chatId]
            return { generations }
        })
    },
}))
