import { t } from 'i18next'

import Alert from '@components/views/Alert'
import { AppSettings } from '@lib/constants/appSettings'
import { useAlertStore } from '@lib/state/components/Alert'
import { Logger } from '@lib/state/Logger'
import { mmkv } from '@lib/storage/MMKV'

import type { CompletionReason } from './API/APIBuilder'
import type { GenerationInputs } from './generation/inputs'
import { finishGeneration } from './generation/lifecycle'
import { getGenerationRuntime } from './generation/runtime'
import {
    appendGeneration,
    enableGenerationInlineReasoning,
    isActiveGeneration,
    primeGenerationReasoning,
    updateGeneration,
    useGenerationState,
} from './generation/state'
import { selectLocalModel } from './Local/models'
import { buildLocalPayload } from './Local/payload'
import { localRuntime, useLocalRuntime } from './Local/runtime'
import { restoreLocalSession, saveLocalSession, type CacheMatch } from './Local/sessions'
import { createStopFilter } from './stopSequenceFilter'

// UI decision stays outside native runtime and session persistence.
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

export async function ensureLocalModel(inputs: GenerationInputs, generationId: number) {
    const session = useLocalRuntime.getState().session
    if (inputs.localModel && inputs.localModel.id !== session?.model.id)
        throw new Error('Local model changed before generation execution')
    const model = await selectLocalModel({
        loaded: session?.model,
        linkedId: inputs.character.links.find((link) => link.type === 'model_id')?.value,
        autoLoad: inputs.autoLoadLocal,
        fallbackId: inputs.fallbackLocalModelId,
    })
    if (session) return session
    return localRuntime.load(model, inputs.localConfig, { generationId })
}

export async function localInference(generationId: number, inputs: GenerationInputs) {
    const generation = useGenerationState.getState().generations[generationId]
    if (!generation || !isActiveGeneration(generation)) return
    const { controller } = getGenerationRuntime(generationId)
    const signal = controller.signal
    const current = () => {
        const generation = useGenerationState.getState().generations[generationId]
        return !signal.aborted && !!generation && isActiveGeneration(generation)
    }
    let reason: CompletionReason = 'failed'
    try {
        signal.throwIfAborted()
        const session = await ensureLocalModel(inputs, generationId)
        signal.throwIfAborted()
        inputs.activateLocalTokenizer()
        const payload = await buildLocalPayload(inputs, session, { continuing: !!generation.text })
        signal.throwIfAborted()
        if (inputs.saveLocalKV) {
            try {
                const proceed = await restoreLocalSession(
                    session,
                    payload.prompt,
                    payload.media_paths ?? [],
                    {
                        signal,
                        warnOnMismatch: inputs.warnOnKVMismatch,
                        confirmMismatch: confirmKVMismatch,
                    }
                )
                if (!proceed) {
                    reason = 'cancelled'
                    return
                }
            } catch (error) {
                signal.throwIfAborted()
                Logger.warn(
                    `Could not restore the local session; rebuilding the prompt: ${String(error)}`
                )
            }
        }
        signal.throwIfAborted()
        const filter = createStopFilter(inputs.useModelTemplate ? [] : inputs.stopSequence)
        const append = (text: string) => {
            if (current() && text) appendGeneration(generationId, text)
        }
        enableGenerationInlineReasoning(generationId)
        const thinking = payload as typeof payload & {
            thinking_forced_open?: boolean
            thinking_end_tag?: string
        }
        if (thinking.thinking_forced_open && thinking.thinking_end_tag)
            primeGenerationReasoning(generationId, thinking.thinking_end_tag)
        updateGeneration(generationId, { status: 'running' })
        let result: Awaited<ReturnType<typeof localRuntime.complete>>
        try {
            result = await localRuntime.complete(session, payload, {
                owner: { generationId },
                signal,
                onToken: (text) => append(filter.push(text)),
            })
        } finally {
            append(filter.flush())
        }
        if (current()) updateGeneration(generationId, { timings: result.timings })
        if (mmkv.getBoolean(AppSettings.PrintContext))
            Logger.info(`Completion Output:\n${result.text}`)
        if (inputs.saveLocalKV && !signal.aborted) {
            try {
                await saveLocalSession(session, payload.prompt, payload.media_paths ?? [])
            } catch (error) {
                Logger.warn(`Could not save the local session: ${String(error)}`)
            }
        }
        reason = signal.aborted ? 'cancelled' : 'completed'
    } catch (error) {
        if (signal.aborted) reason = 'cancelled'
        else Logger.errorToast(t('model.toast.failedToRunLocalInference'), error)
    } finally {
        inputs.activateLocalTokenizer()
        await finishGeneration(generationId, reason)
    }
}

export { localSamplerData } from './Local/payload'
