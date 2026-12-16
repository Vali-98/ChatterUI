import { t } from 'i18next'

import Alert from '@components/views/Alert'
import { AppSettings } from '@lib/constants/appSettings'
import type { CharacterCard } from '@lib/state/characters'
import { useAlertStore } from '@lib/state/components/alert'
import { Logger } from '@lib/state/logger'
import { mmkv } from '@lib/storage/mmkv'

import type { GenerationFields } from './fields'
import type { GenerationRequest } from './request'
import { useGenerationQueue } from './store'
import { formatLocalPayload } from '../local/format'
import { useLocalPreferences } from '../local/preferences'
import { localRuntime, useLocalRuntime, type LocalSession } from '../local/runtime'
import { selectLocalModel } from '../local/selection'
import { restoreLocalSession, saveLocalSession, type CacheMatch } from '../local/sessions'
import { createReasoningParser } from '../reasoning/parser'
import { createStopFilter } from '../stopSequenceFilter'

export type LocalSettings = {
    session: LocalSession
    threads: number
    saveKV: boolean
    warnOnMismatch: boolean
}

export async function obtainLocalSettings(
    chatId: number,
    character: CharacterCard
): Promise<LocalSettings> {
    const preferences = useLocalPreferences.getState()
    const loaded = useLocalRuntime.getState().session
    const model = await selectLocalModel({
        loaded: loaded?.model,
        linkedId: character.links.find((link) => link.type === 'model_id')?.value,
        autoLoad: !!mmkv.getBoolean(AppSettings.AutoLoadLocal),
        fallbackId: preferences.fallbackModelId,
    })
    const session = loaded ?? (await localRuntime.load(model, preferences.config, chatId))
    return {
        session,
        threads: preferences.config.threads,
        saveKV: !!mmkv.getBoolean(AppSettings.SaveLocalKV),
        warnOnMismatch: preferences.warnOnKVMismatch,
    }
}

function confirmKVMismatch(match: CacheMatch, signal: AbortSignal): Promise<boolean> {
    signal.throwIfAborted()
    return new Promise((resolve) => {
        const finish = (proceed: boolean) => {
            signal.removeEventListener('abort', abort)
            resolve(proceed)
        }
        const dismiss = () => finish(false)
        const abort = () => {
            if (useAlertStore.getState().props.onDismiss === dismiss)
                useAlertStore.getState().hide()
            finish(false)
        }
        signal.addEventListener('abort', abort)
        Alert.alert({
            title: t('model.cacheMismatchTitle'),
            description: t('model.cacheMismatchDescription', {
                matched: match.matchLength,
                cached: match.cachedLength,
            }),
            buttons: [
                { label: t('common.actions.cancel'), onPress: dismiss },
                { label: t('model.loadAnyway'), type: 'warning', onPress: () => finish(true) },
            ],
            onDismiss: dismiss,
        })
    })
}

export async function executeLocalRequest(
    fields: GenerationFields & { mode: 'local' },
    request: GenerationRequest,
    format = formatLocalPayload
) {
    const { session, saveKV, warnOnMismatch, threads } = fields.local
    const { signal } = request
    try {
        signal.throwIfAborted()
        const payload = await format(session, {
            prompt: request.prompt,
            samplers: fields.samplers,
            stopSequence: fields.stopSequence,
            threads,
        })
        signal.throwIfAborted()
        if (saveKV) {
            try {
                const proceed = await restoreLocalSession(
                    session,
                    payload.prompt,
                    payload.media_paths ?? [],
                    {
                        signal,
                        warnOnMismatch,
                        confirmMismatch: confirmKVMismatch,
                    }
                )
                if (!proceed) useGenerationQueue.getState().cancel(fields.chatId)
                signal.throwIfAborted()
            } catch (error) {
                signal.throwIfAborted()
                Logger.warn(
                    `Could not restore the local session; rebuilding the prompt: ${String(error)}`
                )
            }
        }
        const parser = createReasoningParser()
        if (payload.thinking_forced_open && payload.thinking_end_tag)
            parser.startReasoning(payload.thinking_end_tag)
        const filter = createStopFilter(fields.stopSequence)
        const receive = (text: string) => {
            const output = parser.push(text)
            if (output.text) request.onData({ type: 'text', content: output.text })
            if (output.reasoning) request.onData({ type: 'reasoning', content: output.reasoning })
        }
        let result: Awaited<ReturnType<typeof localRuntime.complete>>
        try {
            result = await localRuntime.complete(session, payload, {
                chatId: fields.chatId,
                signal,
                onToken: (text) => receive(filter.push(text)),
            })
        } finally {
            receive(filter.flush())
            const tail = parser.finish()
            if (tail.text) request.onData({ type: 'text', content: tail.text })
            if (tail.reasoning) request.onData({ type: 'reasoning', content: tail.reasoning })
        }
        request.onTimings?.(result.timings)
        signal.throwIfAborted()
        request.onFinishReason?.(result.stopped_limit ? 'length' : 'stop')
        if (mmkv.getBoolean(AppSettings.PrintContext))
            Logger.info(`Completion Output:\n${result.text}`)
        if (saveKV) {
            try {
                await saveLocalSession(session, payload.prompt, payload.media_paths ?? [])
            } catch (error) {
                Logger.warn(`Could not save the local session: ${String(error)}`)
            }
        }
    } catch (error) {
        if (signal.aborted) await request.onCancel?.()
        throw error
    }
    await request.onComplete()
}
