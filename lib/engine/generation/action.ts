import { t } from 'i18next'

import type { ChatSwipe } from '@db/schema'
import { runBackgroundTask } from '@lib/background/service'
import { Characters } from '@lib/state/characters'
import { Chats } from '@lib/state/chat'
import { Logger } from '@lib/state/Logger'
import type { SummaryOptions } from '@lib/summaries/actions'
import { createMacroValues } from '@lib/utils/Macros'

import { obtainFields } from './fields'
import { generateCompletion, type CompletionRequest } from './flow/completion'
import {
    generateSummary,
    continueSummary,
    regenerateSummary,
    regenerateSummaryWithLatestHistory,
    consolidateSummaries,
} from './flow/summary'
import { useGenerationQueue, type Generation } from './store'

async function start(operation: Generation, run: () => Promise<void>) {
    try {
        await runBackgroundTask(run)
    } catch (error) {
        if (!operation.controller.signal.aborted)
            Logger.errorToast(t('generation.errors.completionFailed'), error)
    } finally {
        useGenerationQueue.getState().finish(operation)
    }
}

export async function submitMessage(
    chatId: number,
    input: { text: string; attachmentUris?: string[] }
) {
    const operation = useGenerationQueue.getState().reserve(chatId)
    if (!operation) return false
    try {
        const chat = Chats.db.query.chatRow(chatId)
        const character = chat && Characters.db.live.card(chat.character_id).sync()
        const user = Characters.useUserStore.getState().card
        if (!character || !user) throw new Error('A character and user are required')
        const message = await Chats.actions.createTurn(
            chatId,
            {
                userName: user.name,
                characterName: character.name,
                text: input.text,
                attachmentUris: input.attachmentUris,
            },
            {
                signal: operation.controller.signal,
                mutationToken: operation.mutationToken,
                macros: createMacroValues({ char: character.name, user: user.name }, new Date()),
            }
        )
        const swipe = message.swipes.find((item) => item.active)
        if (!swipe) throw new Error('The new reply has no active swipe')
        start(operation, async () =>
            generateCompletion(operation, await obtainFields(chatId), {
                swipeId: swipe.id,
                start: { text: 0, reasoning: 0 },
            })
        )
        return true
    } catch (error) {
        if (!operation.controller.signal.aborted)
            Logger.errorToast(t('chat.input.errors.failedToSend'), error)
        useGenerationQueue.getState().finish(operation)
        return false
    }
}

function startCompletion(request: CompletionRequest) {
    const context = Chats.db.query.swipeContext(request.swipeId)
    if (!context) return false
    const operation = useGenerationQueue.getState().reserve(context.chat_id)
    if (!operation) return false
    start(operation, async () =>
        generateCompletion(operation, await obtainFields(context.chat_id), request)
    )
    return true
}

export const generateResponse = (swipeId: number) =>
    startCompletion({ swipeId, start: { text: 0, reasoning: 0 } })

export function continueResponse(swipe: ChatSwipe) {
    const current = Chats.db.query.swipe(swipe.id)
    if (!current) return false
    const reasoning = Chats.db.query.reasoning(swipe.id)?.content ?? ''
    return startCompletion({
        swipeId: swipe.id,
        start: { text: current.swipe.length, reasoning: reasoning.length },
        saveOptions: { resetLength: current.swipe.length, resetReasoningLength: reasoning.length },
    })
}

export function regenerateResponse(swipe: ChatSwipe) {
    const current = Chats.db.query.swipe(swipe.id)
    if (!current) return false
    const reasoning =
        current.reset_length === null
            ? null
            : (Chats.db.query.reasoning(swipe.id)?.reset_length ?? null)
    return startCompletion({
        swipeId: swipe.id,
        start: { text: current.reset_length ?? 0, reasoning: reasoning ?? 0 },
        saveOptions: {
            startedAt: new Date(),
            resetTimings: true,
            resetLength: current.reset_length,
            resetReasoningLength: reasoning,
        },
    })
}

export const regenerateFullResponse = (swipe: ChatSwipe) =>
    startCompletion({
        swipeId: swipe.id,
        start: { text: 0, reasoning: 0 },
        saveOptions: {
            startedAt: new Date(),
            resetTimings: true,
            resetLength: null,
            resetReasoningLength: null,
        },
    })

export function generateChatSummary(chatId: number, options: SummaryOptions = {}) {
    const operation = useGenerationQueue.getState().reserve(chatId)
    if (!operation) return false
    start(operation, async () => generateSummary(operation, await obtainFields(chatId), options))
    return true
}

export function continueChatSummary(chatId: number, summaryId: number, draftContent?: string) {
    const operation = useGenerationQueue.getState().reserve(chatId)
    if (!operation) return false
    start(operation, async () =>
        continueSummary(operation, await obtainFields(chatId), summaryId, draftContent)
    )
    return true
}

export function regenerateChatSummary(chatId: number, summaryId: number) {
    const operation = useGenerationQueue.getState().reserve(chatId)
    if (!operation) return false
    start(operation, async () =>
        regenerateSummary(operation, await obtainFields(chatId), summaryId)
    )
    return true
}

export function regenerateChatSummaryWithLatestHistory(chatId: number, summaryId: number) {
    const operation = useGenerationQueue.getState().reserve(chatId)
    if (!operation) return false
    start(operation, async () =>
        regenerateSummaryWithLatestHistory(operation, await obtainFields(chatId), summaryId)
    )
    return true
}

export function consolidateChatSummaries(chatId: number, ids: number[]) {
    const operation = useGenerationQueue.getState().reserve(chatId)
    if (!operation) return false
    start(operation, async () => consolidateSummaries(operation, await obtainFields(chatId), ids))
    return true
}

export const abortGeneration = (chatId: number) => useGenerationQueue.getState().cancel(chatId)
