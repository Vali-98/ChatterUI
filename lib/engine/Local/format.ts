import type { CompletionParams, JinjaFormattedChatResult } from 'cui-llama.rn'

import type { SamplerConfigData } from '@lib/constants/SamplerData'

import { getLocalSamplerFields } from './samplers'
import type { LocalSession } from './state'
import type { Message } from '../API/APIBuilder.types'

export type LocalPrompt = {
    prompt: string | Message[]
    samplers: SamplerConfigData
    threads: number
    stopSequence: string[]
}

export type LocalPayload = CompletionParams & {
    prompt: string
    thinking_start_tag?: string
    thinking_end_tag?: string
}

function createPayload(params: LocalPrompt, prompt: string): LocalPayload {
    if (!prompt) throw new Error('Failed to build local prompt')
    return {
        ...getLocalSamplerFields(params.samplers),
        prompt,
        n_threads: params.threads,
        ...(typeof params.prompt === 'string' && params.stopSequence.length
            ? { stop: params.stopSequence }
            : {}),
    }
}

async function formatChat(
    session: LocalSession,
    params: LocalPrompt,
    options: Parameters<LocalSession['context']['getFormattedChat']>[2]
) {
    const formatted = await session.context.getFormattedChat(
        params.prompt as Message[],
        null,
        options
    )
    const payload = createPayload(
        params,
        typeof formatted === 'string' ? formatted : formatted.prompt
    )
    const suffixes: string[] = []
    if (typeof formatted !== 'string') {
        if (formatted.media_paths?.length) payload.media_paths = formatted.media_paths
        if (formatted.type === 'jinja') {
            const jinja = formatted as JinjaFormattedChatResult
            suffixes.push(...(jinja.additional_stops ?? []))
            if (jinja.generation_prompt) suffixes.push(jinja.generation_prompt)
            if (jinja.thinking_start_tag) suffixes.push(jinja.thinking_start_tag)
            payload.thinking_forced_open = jinja.thinking_forced_open
            payload.thinking_start_tag = jinja.thinking_start_tag
            payload.thinking_end_tag = jinja.thinking_end_tag
        }
    }
    return { payload, suffixes }
}

// Context construction is already complete. These functions only format native input.
export async function formatLocalPayload(
    session: LocalSession,
    params: LocalPrompt
): Promise<LocalPayload> {
    if (typeof params.prompt === 'string') return createPayload(params, params.prompt)
    const { payload } = await formatChat(session, params, {
        jinja: true,
        enable_thinking: params.samplers.enable_thinking,
        add_generation_prompt: true,
    })
    return payload
}

export async function formatLocalContinuation(
    session: LocalSession,
    params: LocalPrompt
): Promise<LocalPayload> {
    if (typeof params.prompt === 'string') return createPayload(params, params.prompt)
    const { payload, suffixes } = await formatChat(session, params, {
        jinja: true,
        enable_thinking: params.samplers.enable_thinking,
        add_generation_prompt: false,
    })
    const metadata = session.context.model.metadata as Record<string, unknown>
    for (const name of ['eos', 'eot', 'eom']) {
        const id = Number(metadata[`tokenizer.ggml.${name}_token_id`])
        if (Number.isInteger(id) && id >= 0) suffixes.push(await session.context.detokenize([id]))
    }
    const endings = suffixes.map((suffix) => suffix.trim()).filter(Boolean)
    payload.prompt = payload.prompt.trim()
    let ending = endings.find((suffix) => payload.prompt.endsWith(suffix))
    while (ending) {
        payload.prompt = payload.prompt.slice(0, -ending.length).trimEnd()
        ending = endings.find((suffix) => payload.prompt.endsWith(suffix))
    }
    return payload
}
