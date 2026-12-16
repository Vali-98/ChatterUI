import { t } from 'i18next'

import { AppSettings } from '@lib/constants/appSettings'
import { DEFAULT_CONTINUATION_PROMPT } from '@lib/constants/generation'
import { Logger } from '@lib/state/logger'
import { mmkv } from '@lib/storage/mmkv'
import { FileOperations } from '@lib/utils/file'
import { applyMacros } from '@lib/utils/macros'

import type { APIConfiguration, Message } from '../api/builder.types'
import type {
    ContextItem,
    ContextMessage,
    ContextReplacement,
    DataSource,
    DataSourceResult,
    MessageLoader,
    MessageMetadata,
    MetadataLoader,
    ReplacementDataSource,
    SourceContext,
} from '../dataSources/types'
import { getSystemPrompt } from '../promptFormat'

export type ContextStats = {
    total: number
    capacity: number
    response: number
    system: number
    history: number
    summaries: number
    dataSources: number
    summarizedMessages: number
    rawHistory: number
}

export type ContextBuilderParams = SourceContext & {
    completionType: APIConfiguration['request']['completionType']
    messages?: ContextItem[]
    loadMetadata?: MetadataLoader
    loadMessages?: MessageLoader
    overrides?: ContextItem[]
    dataSources: (DataSource | ReplacementDataSource)[]
    maxLength: number
    continuationPrompt?: string
    includeReasoning?: boolean
    bypassContextLength?: boolean
    textFilter: { sendFilteredText: boolean; filter: string[] }
}

type BuiltMessage = ContextMessage & { id?: number; attachments?: unknown[] }

const filterText = (text: string, params: ContextBuilderParams) => {
    let result = applyMacros(text, params.macros ?? {})
    if (!params.textFilter.sendFilteredText)
        for (const pattern of params.textFilter.filter)
            result = result.replace(new RegExp(pattern, 'gi'), '')
    return result
}

function messageFormatTokens(params: ContextBuilderParams, role: ContextMessage['role']) {
    if (params.completionType.type === 'chatCompletions') return 0
    const cache = params.cache.instructCache
    return role === 'user'
        ? cache.input_prefix_length + cache.input_suffix_length
        : cache.output_prefix_length + cache.output_suffix_length
}

function continuationFormatTokens(params: ContextBuilderParams) {
    return params.completionType.type === 'textCompletions'
        ? params.cache.instructCache.last_output_prefix_length
        : 0
}

function getContextSetup(params: ContextBuilderParams) {
    const sources = params.dataSources
        .filter((source): source is DataSource => !('type' in source))
        .sort((a, b) => a.priority - b.priority)
    const replacements: ContextReplacement[] = []
    for (const source of params.dataSources) {
        if (!('type' in source)) continue
        for (const item of source.retrieve()) {
            if (
                !replacements.some(
                    (other) =>
                        item.startEntryId <= other.endEntryId &&
                        item.endEntryId >= other.startEntryId
                )
            )
                replacements.push(item)
        }
    }
    const system = filterText(
        getSystemPrompt({
            instruct: params.instruct,
            user: params.user,
            character: params.character,
            ...params.cache,
            macroValues: params.macros,
            usePrefix: params.completionType.type === 'textCompletions',
            useSuffix: false,
        }).systemPrompt,
        params
    )
    const reservation = sources.reduce((sum, source) => sum + source.tokenBudget, 0)
    const fallback = params.continuationPrompt?.trim() || DEFAULT_CONTINUATION_PROMPT
    // A conservative reservation can leave a little unused space when the final message
    // is already a user turn. Keep it simple; the cost is negligible in usual contexts.
    const fallbackText =
        params.completionType.type === 'chatCompletions' && params.completionType.endWithUserTurn
            ? fallback
            : ''
    const suffixTokens =
        params.completionType.type === 'textCompletions'
            ? params.cache.instructCache.system_suffix_length + continuationFormatTokens(params)
            : 0
    return { sources, replacements, system, reservation, fallback, fallbackText, suffixTokens }
}

async function readContextMetadata(
    params: ContextBuilderParams,
    beforeId: number,
    replacements: ContextReplacement[]
) {
    const ranges = replacements.map(({ startEntryId, endEntryId }) => ({
        startEntryId,
        endEntryId,
    }))
    const rows: MessageMetadata[] = params.loadMetadata
        ? await params.loadMetadata(beforeId, ranges)
        : [...(params.messages ?? [])].filter((item) => item.id < beforeId)
    const items = rows.map((item) => {
        const override = params.overrides?.find((override) => override.id === item.id)
        return override ? { ...item, tokens: override.tokens } : item
    })
    for (const replacement of replacements)
        if (replacement.endEntryId < beforeId)
            items.push({
                id: replacement.endEntryId,
                role: 'user',
                tokens: replacement.tokenLength,
                replacement,
            })
    return items.sort((a, b) => b.id - a.id).slice(0, 128)
}

const estimateItem = (item: MessageMetadata, params: ContextBuilderParams) =>
    item.tokens +
    (item.imageTokens ?? 0) +
    (params.instruct.names ? (item.nameTokens ?? 0) : 0) +
    (params.instruct.timestamp && !item.replacement ? 10 : 0)

export async function estimateContext(params: ContextBuilderParams) {
    const setup = getContextSetup(params)
    const overhead =
        Math.ceil((setup.system.length + setup.fallbackText.length) / 4) +
        setup.reservation +
        setup.suffixTokens
    const items: MessageMetadata[] = []
    let used = overhead
    let before = Infinity
    while (used < params.maxLength) {
        const page = await readContextMetadata(params, before, setup.replacements)
        if (!page.length) break
        for (const item of page) {
            const tokens = estimateItem(item, params) + messageFormatTokens(params, item.role)
            used += tokens
            if (used > params.maxLength) break
            items.unshift({ ...item, tokens })
        }
        before = page.at(-1)!.id
    }
    return {
        total: used,
        capacity: params.maxLength,
        historyBudget: Math.max(0, params.maxLength - overhead),
        items,
    }
}

export async function buildContext(params: ContextBuilderParams) {
    const delta = performance.now()
    const setup = getContextSetup(params)
    let system = setup.system
    const systemTokens = await params.tokenizer(system)
    const fallbackTokens = await params.tokenizer(setup.fallbackText)
    let total = systemTokens + setup.reservation + fallbackTokens + setup.suffixTokens
    const messages: BuiltMessage[] = []
    const included: ContextItem[] = []
    const stats: ContextStats = {
        total: 0,
        capacity: params.maxLength,
        response: 0,
        system: systemTokens,
        history: 0,
        summaries: 0,
        dataSources: 0,
        summarizedMessages: 0,
        rawHistory: 0,
    }
    if (total > params.maxLength && !params.bypassContextLength)
        Logger.warnToast(t('generation.warn.systemPromptExceedsContext'))
    let before = Infinity
    let last = true
    let truncated = false
    let hasImage = false
    while (!truncated) {
        const page = await readContextMetadata(params, before, setup.replacements)
        if (!page.length) break
        const selected: MessageMetadata[] = []
        let estimated = 0
        for (const item of page) {
            selected.push(item)
            estimated += Math.max(
                1,
                estimateItem(item, params) + messageFormatTokens(params, item.role)
            )
            if (!params.bypassContextLength && estimated >= params.maxLength - total) break
        }
        const storedIds = selected
            .filter(
                (item) =>
                    !item.replacement &&
                    !params.overrides?.some((override) => override.id === item.id)
            )
            .map((item) => item.id)
        const rows = params.loadMessages
            ? await params.loadMessages(storedIds)
            : (params.messages ?? [])
        for (const metadata of selected) {
            const replacement = metadata.replacement
            const item: ContextItem | undefined = replacement
                ? { ...metadata, content: replacement.content }
                : (params.overrides?.find((item) => item.id === metadata.id) ??
                  rows.find((item) => item.id === metadata.id))
            if (!item) throw new Error('Message content is unavailable')
            const reasoning =
                params.includeReasoning && !params.instruct.hide_think_tags && item.reasoning
                    ? `<think>${item.reasoning}</think>\n`
                    : ''
            const name = params.instruct.names && item.name ? `${item.name}: ` : ''
            const timestamp =
                params.instruct.timestamp && item.date
                    ? `[${item.date.toDateString()} ${item.date.toLocaleTimeString()}]\n`
                    : ''
            const content = filterText(`${timestamp}${name}${reasoning}${item.content}`, params)
            const attachments = (item.attachments ?? []).filter((attachment) => {
                const type = params.completionType
                if (type.type !== 'chatCompletions') return false
                if (attachment.type === 'audio')
                    return params.instruct.send_audio && type.supportsAudio
                if (!params.instruct.send_images || !type.supportsImages) return false
                if (params.instruct.last_image_only && hasImage) return false
                hasImage = true
                return true
            })
            if (last && !item.content && !reasoning && !attachments.length) continue
            const tokens =
                estimateItem(metadata, params) +
                (last && item.role === 'assistant'
                    ? continuationFormatTokens(params)
                    : messageFormatTokens(params, item.role))
            if (total + tokens > params.maxLength && !params.bypassContextLength) {
                truncated = true
                break
            }
            const media = await Promise.all(
                attachments.map(async (attachment) => {
                    const data = await FileOperations.readBase64Async(attachment.uri)
                    return attachment.type === 'image'
                        ? {
                              type: 'image_url',
                              image_url: { url: `data:${attachment.mime_type};base64,${data}` },
                          }
                        : {
                              type: 'input_audio',
                              input_audio: {
                                  data,
                                  format:
                                      attachment.mime_type === 'audio/mpeg'
                                          ? 'mp3'
                                          : attachment.mime_type.split('/')[1],
                              },
                          }
                })
            )
            messages.unshift({
                id: item.id,
                role: item.role,
                content,
                ...(media.length ? { attachments: media } : {}),
            })
            included.unshift({ ...item, tokens })
            total += tokens
            if (replacement) {
                stats.summaries += tokens
                stats.summarizedMessages += replacement.summarizedMessages
                stats.rawHistory += replacement.rawHistory
            } else {
                stats.history += tokens
                stats.rawHistory += tokens
            }
            last = false
        }
        before = selected.at(-1)!.id
    }
    const pendingInsertions: DataSourceResult[] = []
    for (const source of setup.sources) {
        const remaining = params.maxLength - total
        if (remaining <= 0 && source.tokenBudget === 0) {
            Logger.info(`[DataSource:${source.name}] skipped (no remaining budget)`)
            continue
        }
        const results = await source.retrieve(
            params,
            messages,
            params.maxLength,
            total,
            source.tokenBudget || remaining,
            !truncated
        )
        total -= source.tokenBudget
        for (const result of results) {
            const location =
                result.position.type === 'relative' ? result.position.location : undefined
            const text = filterText(result.content, params)
            const formatting =
                location === 'before_system' || location === 'afterSystem'
                    ? await params.tokenizer('\n')
                    : location === 'afterLast' && result.role === 'assistant'
                      ? continuationFormatTokens(params)
                      : messageFormatTokens(params, result.role ?? 'user')
            const cost = result.tokenLength + formatting
            if (total + cost > params.maxLength && !params.bypassContextLength) continue
            total += cost
            stats.dataSources += cost
            pendingInsertions.push({ ...result, content: text })
            Logger.info(
                `[DataSource:${source.name}] inserted ${result.tokenLength} tokens from ${result.source}`
            )
        }
    }
    const prepends: string[] = []
    for (const result of pendingInsertions) {
        const location = result.position.type === 'relative' ? result.position.location : undefined
        if (location === 'before_system') prepends.push(result.content)
        else if (location === 'afterSystem') system += '\n' + result.content
        else {
            const message = { role: result.role ?? 'user', content: result.content }
            if (result.position.type === 'index')
                messages.splice(Math.max(0, messages.length - result.position.location), 0, message)
            else if (location === 'beforeLast')
                messages.splice(Math.max(0, messages.length - 1), 0, message)
            else messages.push(message)
        }
    }
    if (prepends.length) system = [...prepends, system].join('\n')
    const type = params.completionType
    let prompt: string | Message[]
    if (type.type === 'chatCompletions') {
        if (type.endWithUserTurn && messages.at(-1)?.role === 'assistant')
            messages.push({ role: 'user', content: setup.fallback })
        else total -= fallbackTokens
        prompt = [
            { role: type.systemRole, [type.contentName]: system },
            ...messages.map((item) => ({
                role: item.role === 'user' ? type.userRole : type.assistantRole,
                [type.contentName]: item.attachments?.length
                    ? [{ type: 'text', text: item.content }, ...item.attachments]
                    : item.content,
            })),
        ] as Message[]
    } else {
        prompt = renderTextContext(system, messages, params)
    }
    if (!messages.length) {
        Logger.warnToast(t('generation.warn.noMessagesAddedCheckLogs'))
        Logger.warn(
            'No messages were added to the context. This can be caused by:\n- Generated Length is too high, lower it in Formatting\n- Your context length is too low\n- Your first message is too long'
        )
    }
    stats.total = total
    Logger.info(`Approximate Context Size: ${total}`)
    Logger.info(`${(performance.now() - delta).toFixed(2)}ms`)
    if (mmkv.getBoolean(AppSettings.PrintContext)) {
        let context = prompt
        if (type.type === 'chatCompletions' && typeof prompt !== 'string')
            context = prompt.map((message) => {
                const content = message[type.contentName]
                return typeof content === 'string'
                    ? message
                    : {
                          ...message,
                          [type.contentName]: content.filter(
                              (part) => part.type === 'text' || part.type === 'input_text'
                          ),
                      }
            })
        Logger.info('Input Context')
        Logger.info(typeof context === 'string' ? context : JSON.stringify(context))
    }
    return { prompt, stats, included, messages }
}

function renderTextContext(system: string, messages: BuiltMessage[], params: ContextBuilderParams) {
    const instruct = params.instruct
    let prompt = system + instruct.system_suffix
    for (let i = 0; i < messages.length; i++) {
        const item = messages[i]
        const continuing = i === messages.length - 1 && item.role === 'assistant'
        prompt +=
            (item.role === 'user'
                ? instruct.input_prefix
                : continuing
                  ? instruct.last_output_prefix
                  : instruct.output_prefix) +
            item.content +
            (item.role === 'user'
                ? instruct.input_suffix
                : continuing
                  ? ''
                  : instruct.output_suffix) +
            (instruct.wrap && !continuing ? '\n' : '')
    }
    if (messages.at(-1)?.role !== 'assistant') prompt += instruct.last_output_prefix
    return filterText(prompt, params)
}
