import { AppSettings } from '@lib/constants/appSettings'
import { Chats } from '@lib/state/chat'
import { loadMessageMetadata, loadMessages } from '@lib/state/chat/db'
import { notifyGenerationComplete } from '@lib/state/chat/notifications'
import type { UpdateSwipeOptions } from '@lib/state/chat/types'
import { Logger } from '@lib/state/Logger'
import { mmkv } from '@lib/storage/MMKV'
import { planAutomaticSummary } from '@lib/summaries/actions'
import { useSummarySettingsStore } from '@lib/summaries/settingsStore'
import { appendTTSText, finishTTSSource, startTTSSession } from '@lib/tts/player'
import { useTTSSettingsStore } from '@lib/tts/settingsStore'

import { consolidateSummaries, continueSummary, generateSummary } from './summary'
import { generateTitle } from './title'
import { getDataSources } from '../../DataSources'
import { createSummaryDataSource } from '../../DataSources/summarySource'
import type { ContextItem } from '../../DataSources/types'
import { buildContext, estimateContext } from '../contextBuilder'
import type { GenerationFields } from '../fields'
import { executeGeneration, continueGeneration } from '../request'
import { useGenerationQueue, type Generation } from '../store'

export type CompletionRequest = {
    swipeId: number
    start: { text: number; reasoning: number }
    saveOptions?: UpdateSwipeOptions
}

async function obtainCompletionFields(common: GenerationFields, request: CompletionRequest) {
    const swipe = Chats.db.query.swipe(request.swipeId)
    const message = swipe && Chats.db.live.message(swipe.entry_id).sync()
    if (!swipe || !message || message.chat_id !== common.chatId)
        throw new Error('Reply no longer exists')
    const text = swipe.swipe.slice(0, request.start.text)
    const reasoning = (Chats.db.query.reasoning(swipe.id)?.content ?? '').slice(
        0,
        request.start.reasoning
    )
    const target: ContextItem = {
        id: message.id,
        role: 'assistant',
        content: text,
        reasoning,
        name: message.name,
        date: swipe.send_date,
        attachments: message.attachments,
        tokens:
            ((text === swipe.swipe ? swipe.token_length : null) ?? Math.ceil(text.length / 4)) +
            (common.includeReasoning && !common.instruct.hide_think_tags
                ? Math.ceil(reasoning.length / 4)
                : 0),
    }
    const fields: GenerationFields = {
        ...common,
        throughId: message.id,
        summaryCutoff: Chats.db.query.historyCutoff(
            common.chatId,
            message.id,
            text.trim() ? [] : [message.id]
        ),
        overrides: [target],
        dataSources: await getDataSources(common.chatId, {
            macros: common.macros!,
            tokenizer: common.tokenizer,
        }),
        loadMetadata: async (beforeId, ranges) =>
            loadMessageMetadata(common.chatId, {
                throughId: message.id,
                beforeId: Number.isFinite(beforeId) ? beforeId : undefined,
                limit: 128,
                includeReasoning: common.includeReasoning && !common.instruct.hide_think_tags,
                excludeRanges: ranges.map(({ startEntryId, endEntryId }) => ({
                    start_entry_id: startEntryId,
                    end_entry_id: endEntryId,
                })),
            }),
        loadMessages: async (ids) => loadMessages(common.chatId, ids),
    }
    if (useSummarySettingsStore.getState().enabled)
        fields.dataSources.push(createSummaryDataSource(common.chatId, fields.summaryCutoff))
    return { fields, target }
}

export async function generateCompletion(
    operation: Generation,
    common: GenerationFields,
    request: CompletionRequest
) {
    const { chatId, controller, mutationToken } = operation
    controller.signal.throwIfAborted()
    const { fields, target } = await obtainCompletionFields(common, request)
    let text = target.content
    let reasoning = target.reasoning ?? ''
    let receivedOutput = false
    let timings: UpdateSwipeOptions['timings']
    let speechId: number | undefined
    const update = (changes: Partial<Generation>) =>
        useGenerationQueue.getState().update(operation, changes)
    update({ swipeId: request.swipeId, text, reasoning })

    const summarySettings = useSummarySettingsStore.getState()
    if (summarySettings.enabled && summarySettings.autoGenerate) {
        const context = await estimateContext(fields)
        const plan = planAutomaticSummary(chatId, context, fields.summaryCutoff)
        if (plan)
            try {
                if (plan.kind === 'continue')
                    await continueSummary(operation, fields, plan.summaryId)
                else if (plan.kind === 'consolidation')
                    await consolidateSummaries(operation, fields, plan.summaryIds)
                else await generateSummary(operation, fields, plan)
            } catch (error) {
                controller.signal.throwIfAborted()
                Logger.stackTrace(error)
            }
    }
    controller.signal.throwIfAborted()
    update({ stage: 'generating' })
    const context = await buildContext(fields)
    update({ context: { ...context.stats, response: fields.samplers.genamt } })
    const speech = useTTSSettingsStore.getState()
    const eligibleSpeech = speech.enabled && Chats.useChatState.getState().id === chatId
    if (eligibleSpeech && speech.liveTTS)
        speechId = startTTSSession(
            {
                kind: 'live',
                chatId,
                swipeId: request.swipeId,
                messageId: target.id,
                name: fields.character.name,
            },
            { automatic: true, initialText: text }
        )

    const saveReply = async () => {
        if (!receivedOutput) return
        update({ stage: 'saving' })
        await Chats.actions.saveGeneratedReply(chatId, request.swipeId, text, {
            ...request.saveOptions,
            reasoning,
            timings,
            tokenizer: fields.tokenizer,
            mutationToken,
            updateFinished: true,
        })
    }
    try {
        const execute = text || reasoning ? continueGeneration : executeGeneration
        await execute(fields, {
            prompt: context.prompt,
            signal: controller.signal,
            onTimings: (value) => {
                timings = value
            },
            onData: (output) => {
                if (output.type === 'tool_call') return
                receivedOutput = true
                if (output.type === 'text') {
                    text += output.content
                    if (speechId !== undefined) appendTTSText(speechId, output.content)
                } else reasoning += output.content
                update({ text, reasoning })
            },
            onComplete: saveReply,
            onCancel: saveReply,
        })
    } finally {
        if (speechId !== undefined) finishTTSSource(speechId)
    }
    if (
        eligibleSpeech &&
        speech.auto &&
        !speech.liveTTS &&
        receivedOutput &&
        Chats.useChatState.getState().id === chatId
    ) {
        const id = startTTSSession(
            {
                kind: 'completion',
                chatId,
                swipeId: request.swipeId,
                messageId: target.id,
                name: fields.character.name,
            },
            { automatic: true }
        )
        if (id !== undefined) {
            appendTTSText(id, text)
            finishTTSSource(id)
        }
    }
    if (receivedOutput && mmkv.getBoolean(AppSettings.NotifyOnComplete))
        try {
            await notifyGenerationComplete({
                chatId,
                characterId: fields.character.id,
                characterName: fields.character.name,
                text,
            })
        } catch (error) {
            Logger.warn(`Completion notification failed: ${String(error)}`)
        }
    if (receivedOutput && text.trim() && mmkv.getBoolean(AppSettings.AutoGenerateTitle))
        await generateTitle(operation, fields)
}
