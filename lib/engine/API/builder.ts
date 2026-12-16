import { nativeApplicationVersion } from 'expo-application'
import { t } from 'i18next'

import { CLAUDE_VERSION } from '@lib/constants/generation'
import { StreamFetch } from '@lib/engine/streamFetch'
import { Logger } from '@lib/state/logger'
import { getNestedValue } from '@lib/utils/parsing'

import { APIConfiguration } from './builder.types'
import { buildRequest, RequestBuilderParams } from './requestBuilder'
import { createReasoningParser } from '../reasoning/parser'
import { createStopFilter } from '../stopSequenceFilter'

export type CompletionReason = 'completed' | 'cancelled' | 'failed'

type DataOutput = {
    type: 'text' | 'reasoning' | 'tool_call'
    content: string
}

export interface APIRequestParams extends RequestBuilderParams {
    onFinishReason?: (reason: string) => void
    /** Disable when the caller already presents failures through an operation notice. */
    showErrorToast?: boolean
    onData: (data: DataOutput) => void
    onComplete: () => void | Promise<void>
    onCancel?: () => void | Promise<void>
    signal: AbortSignal
}

const reportRequestError = (
    params: { showErrorToast?: boolean },
    message: string,
    cause?: unknown
) => {
    if (params.showErrorToast !== false) Logger.errorToast(message, cause)
    else Logger.error(cause === undefined ? message : `${message}: ${cause}`)
}

const sendRemoteRequest = async (
    params: APIRequestParams,
    onFinish: (reason: CompletionReason) => void
): Promise<void> => {
    const { apiConfig, apiValues, stopSequence, onData } = params
    let finalized = false
    const filters = {
        text: createStopFilter(stopSequence),
        reasoning: createStopFilter(stopSequence),
    }
    const emit = (type: 'text' | 'reasoning', content: string) => {
        if (content) onData({ type: type, content: content })
    }
    const finish = (reason: CompletionReason) => {
        if (finalized) return
        finalized = true
        emit('reasoning', filters.reasoning.flush())
        emit('text', filters.text.flush())
        onFinish(reason)
    }
    try {
        if (params.signal.aborted) {
            finish('cancelled')
            return
        }
        const payload = await buildRequest(params)
        if (params.signal.aborted) {
            finish('cancelled')
            return
        }
        if (!payload) {
            reportRequestError(params, t('generation.errors.payloadConstructionFailed'))
            finish('failed')
            return
        }
        const header: Record<string, string> = {}
        if (apiConfig.features.useKey) {
            if (apiConfig.name === 'Claude') header['anthropic-version'] = CLAUDE_VERSION
            header[apiConfig.request.authHeader] = apiConfig.request.authPrefix + apiValues.key
        }
        const parseOutput = (
            event: unknown,
            pattern: string | string[],
            type: 'text' | 'reasoning'
        ) => {
            const content = getNestedValue(event, pattern)
            if (typeof content === 'string') emit(type, filters[type].push(content))
        }
        await responses[apiConfig.request.requestType]({
            endpoint: apiValues.endpoint,
            payload: typeof payload === 'string' ? payload : JSON.stringify(payload),
            signal: params.signal,
            onEvent: (event) => {
                const parsed = typeof event === 'string' ? JSON.parse(event) : event
                const finishReason =
                    parsed?.choices?.[0]?.finish_reason ??
                    parsed?.delta?.stop_reason ??
                    parsed?.stop_reason
                if (typeof finishReason === 'string') params.onFinishReason?.(finishReason)
                const reasoning = apiConfig.request.reasoningParsePattern
                if (reasoning && apiConfig.request.completionType.type === 'chatCompletions')
                    parseOutput(parsed, reasoning, 'reasoning')
                parseOutput(parsed, apiConfig.request.responseParsePattern, 'text')
            },
            header: header,
            showErrorToast: params.showErrorToast,
            onFinish: finish,
        })
    } catch (error) {
        reportRequestError(params, t('generation.errors.completionFailed'), error)
        if (finalized) throw error
        finish(params.signal.aborted ? 'cancelled' : 'failed')
    }
}

// Parsing belongs to execution; output accumulation and persistence belong to the calling flow.
export async function executeRequest(params: APIRequestParams) {
    const parser = createReasoningParser()
    const outcome: { reason: CompletionReason } = { reason: 'failed' }
    const emit = (type: 'text' | 'reasoning', content: string) => {
        if (content) params.onData({ type, content })
    }
    try {
        params.signal.throwIfAborted()
        const send = sendRemoteRequest(
            {
                ...params,
                onData: (output) => {
                    if (params.signal.aborted) return
                    if (output.type === 'reasoning') emit('reasoning', output.content)
                    else if (output.type === 'text') {
                        const parsed = parser.push(output.content)
                        emit('text', parsed.text)
                        emit('reasoning', parsed.reasoning)
                    } else params.onData(output)
                },
            },
            (result) => {
                outcome.reason = result
            }
        )
        try {
            await send
        } finally {
            const tail = parser.finish()
            emit('text', tail.text)
            emit('reasoning', tail.reasoning)
        }
        if (outcome.reason !== 'completed') {
            params.signal.throwIfAborted()
            throw new Error(`Generation ${outcome.reason}`)
        }
    } catch (error) {
        if (params.signal.aborted) await params.onCancel?.()
        throw error
    }
    await params.onComplete()
}

type SenderParams = {
    showErrorToast?: boolean
    signal: AbortSignal
    endpoint: string
    payload: string
    header: Record<string, string>
    onEvent: (event: any) => void
    onFinish: (reason: CompletionReason) => void | Promise<void>
}

const hordeResponse = async (params: SenderParams): Promise<void> => {
    const endpoint = 'https://aihorde.net/api/v2/'
    const controller = new AbortController()
    let generationId = ''
    let cancelled = false
    let deleted = false
    const headers = {
        ...params.header,
        'Client-Agent': `ChatterUI:${nativeApplicationVersion}:https://github.com/Vali-98/ChatterUI`,
        accept: 'application/json',
        'content-type': 'application/json',
    }
    const deleteJob = () => {
        if (!generationId || deleted) return
        deleted = true
        void fetch(`${endpoint}generate/text/status/${generationId}`, {
            method: 'DELETE',
            headers: headers,
        }).catch(Logger.error)
    }
    const abort = () => {
        cancelled = true
        controller.abort()
        deleteJob()
    }
    const wait = () =>
        new Promise<void>((resolve) => {
            const finish = () => {
                clearTimeout(timer)
                controller.signal.removeEventListener('abort', finish)
                resolve()
            }
            const timer = setTimeout(finish, 5000)
            controller.signal.addEventListener('abort', finish, { once: true })
            if (cancelled) finish()
        })
    params.signal.addEventListener('abort', abort)
    let reason: CompletionReason = 'completed'
    try {
        if (params.signal.aborted) abort()
        if (cancelled) return
        const response = await fetch(`${endpoint}generate/text/async`, {
            method: 'POST',
            body: params.payload,
            headers: headers,
            signal: controller.signal,
        })
        if (response.status !== 202)
            throw new Error(`Horde request failed (${response.status}): ${await response.text()}`)
        generationId = (await response.json()).id
        if (!generationId) throw new Error('Horde did not return a generation ID')
        if (cancelled) {
            deleteJob()
            return
        }
        while (!cancelled) {
            await wait()
            if (cancelled) return
            const status = await fetch(`${endpoint}generate/text/status/${generationId}`, {
                headers: headers,
                signal: controller.signal,
            })
            if (!status.ok)
                throw new Error(`Horde polling failed (${status.status}): ${await status.text()}`)
            const result = await status.json()
            if (cancelled) return
            if (result.faulted) throw new Error('Horde generation failed')
            if (result.done) {
                params.onEvent(result)
                return
            }
        }
    } catch (error) {
        if (!cancelled) {
            reason = 'failed'
            reportRequestError(params, t('generation.errors.generationFailed'), error)
        }
    } finally {
        params.signal.removeEventListener('abort', abort)
        if (cancelled) reason = 'cancelled'
        await params.onFinish(reason)
    }
}

const readableStreamResponse = async (params: SenderParams): Promise<void> => {
    const sse = new StreamFetch()
    let failed = false
    sse.setOnEvent((data) => {
        if (!data.trim()) return
        const event = JSON.parse(data)
        if (event?.error)
            throw new Error(
                typeof event.error === 'string' ? event.error : JSON.stringify(event.error)
            )
        params.onEvent(event)
    })
    sse.setOnError(() => {
        failed = true
        reportRequestError(params, t('generation.errors.generationFailed'))
    })
    await sse
        .start({
            endpoint: params.endpoint,
            body: params.payload,
            method: 'POST',
            signal: params.signal,
            headers: {
                accept: 'application/json',
                'Content-Type': 'application/json',
                ...params.header,
            },
        })
        .then(async () => {
            const reason: CompletionReason = failed
                ? 'failed'
                : params.signal.aborted
                  ? 'cancelled'
                  : 'completed'
            await params.onFinish(reason)
        })
}

const responses: Record<
    APIConfiguration['request']['requestType'],
    (params: SenderParams) => Promise<void>
> = {
    horde: hordeResponse,
    stream: readableStreamResponse,
}
