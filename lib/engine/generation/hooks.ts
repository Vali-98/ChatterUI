import { useMMKVBoolean } from 'react-native-mmkv'
import { useShallow } from 'zustand/react/shallow'

import { AppSettings } from '@lib/constants/appSettings'
import { useAppModeStore } from '@lib/state/appMode'
import { Chats } from '@lib/state/chat'

import { useGenerationQueue, type Generation } from './store'
import { useLocalModelResourceState } from '../local/operations'

export type GenerationStatus = Pick<
    Generation,
    'chatId' | 'stage' | 'summaryId' | 'controller' | 'summaryController'
>

export const useChatGeneration = (chatId?: number) =>
    useGenerationQueue(
        useShallow((state): GenerationStatus | undefined => {
            const generation = chatId === undefined ? undefined : state.generations[chatId]
            if (!generation) return
            return {
                chatId: generation.chatId,
                stage: generation.stage,
                summaryId: generation.summaryId,
                controller: generation.controller,
                summaryController: generation.summaryController,
            }
        })
    )

export const useChatGenerating = (chatId?: number) =>
    useGenerationQueue((state) => chatId !== undefined && !!state.generations[chatId])

export const useCharacterGenerating = (characterId?: number) => {
    const chatIds = useGenerationQueue(useShallow((state) => Object.keys(state.generations)))
    return (
        characterId !== undefined &&
        chatIds.some((id) => Chats.db.query.chatRow(Number(id))?.character_id === characterId)
    )
}

export const useSwipeGeneration = (swipeId: number) =>
    useGenerationQueue((state) =>
        Object.values(state.generations).find((generation) => generation.swipeId === swipeId)
    )

export const useCanStartGeneration = (chatId?: number) => {
    const mode = useAppModeStore((state) => state.appMode)
    const [concurrent] = useMMKVBoolean(AppSettings.ConcurrentGenerations)
    const busy = useGenerationQueue(
        (state) =>
            (chatId !== undefined && !!state.generations[chatId]) ||
            ((mode === 'local' || concurrent === false) &&
                Object.keys(state.generations).length > 0)
    )
    const modelBusy = useLocalModelResourceState((state) => state.operations > 0)
    return chatId !== undefined && !busy && !(mode === 'local' && modelBusy)
}
