import { AppSettings } from '@lib/constants/appSettings'
import type { SamplerConfigData } from '@lib/constants/SamplerData'
import { useTextFilterStore } from '@lib/hooks/TextFilter'
import { useAppModeStore } from '@lib/state/AppMode'
import { Characters } from '@lib/state/characters'
import { countCharacterTokens, prepareCharacterTokenText } from '@lib/state/characters/tokenCache'
import { Chats } from '@lib/state/chat'
import { useGenerationSettingsStore } from '@lib/state/generationSettingsStore'
import { Instructs, type InstructTokenCache, type InstructType } from '@lib/state/Instructs'
import { getCurrentSampler } from '@lib/state/samplerStore'
import { mmkv } from '@lib/storage/MMKV'
import { applyMacros, createMacroValues } from '@lib/utils/Macros'
import { getNestedValue } from '@lib/utils/Parsing'

import type { ContextBuilderParams } from './contextBuilder'
import { obtainLocalSettings, type LocalSettings } from './local'
import type { APIConfiguration, APIValues } from '../API/APIBuilder.types'
import { useConnectionStore } from '../API/connectionStore'
import { countLocalTokens } from '../Local/runtime'
import { Tokenizer } from '../Tokenizer'

export type GenerationFields = ContextBuilderParams & {
    chatId: number
    maxContext: number
    throughId: number
    summaryCutoff?: number
    samplers: SamplerConfigData
    stopSequence: string[]
    tokenizer: (text: string, images?: string[]) => Promise<number>
} & (
        | { mode: 'remote'; apiConfig: APIConfiguration; apiValues: APIValues }
        | { mode: 'local'; local: LocalSettings }
    )

// Collate application data once. Flows supply their loaders, sources and output handlers.
export async function obtainFields(chatId: number): Promise<GenerationFields> {
    const chat = Chats.db.query.chatRow(chatId)
    if (!chat) throw new Error('Chat no longer exists')
    const selectedCharacter = Characters.db.live.card(chat.character_id).sync()
    const selectedUser = Characters.useUserStore.getState().card
    if (!selectedCharacter || !selectedUser) throw new Error('A character and user are required')
    const character = { ...selectedCharacter }
    const user = { ...selectedUser }
    const mode = useAppModeStore.getState().appMode
    const transport =
        mode === 'local'
            ? { mode: 'local' as const, local: await obtainLocalSettings(chatId, character) }
            : obtainRemoteSettings()
    let completionType: ContextBuilderParams['completionType']
    let nativeTokenizer: (text: string, media?: string[]) => Promise<number>
    if (transport.mode === 'local') {
        const { session } = transport.local
        const support = (await session.context.isMultimodalEnabled())
            ? await session.context.getMultimodalSupport()
            : undefined
        completionType = mmkv.getBoolean(AppSettings.UseModelTemplate)
            ? {
                  type: 'chatCompletions',
                  userRole: 'user',
                  assistantRole: 'assistant',
                  systemRole: 'system',
                  contentName: 'content',
                  supportsImages: !!support?.vision,
                  supportsAudio: !!support?.audio,
              }
            : { type: 'textCompletions' }
        nativeTokenizer = (text, media = []) => countLocalTokens(session, text, media)
    } else {
        completionType = transport.apiConfig.request.completionType
        nativeTokenizer = Tokenizer.useTokenizerState.getState().getTokenCount
    }
    const samplers = { ...getCurrentSampler() }
    const rawInstruct = Instructs.useInstruct.getState().data ?? Instructs.defaultInstruct
    const macros = createMacroValues({ char: character.name, user: user.name }, new Date())
    const instruct: InstructType = { ...rawInstruct, stop_sequence: [...rawInstruct.stop_sequence] }
    for (const key of Object.keys(instruct) as (keyof InstructType)[])
        if (typeof instruct[key] === 'string' && key !== 'prompt_format')
            Object.assign(instruct, { [key]: applyMacros(instruct[key] as string, macros) })
    const filter = useTextFilterStore.getState()
    const textFilter = { sendFilteredText: filter.sendFilteredText, filter: [...filter.filter] }
    const tokenCounts = new Map<string, number>()
    const tokenizer = async (text: string, images: string[] = []) => {
        const key = JSON.stringify([text, images])
        const cached = tokenCounts.get(key)
        if (cached !== undefined) return cached
        const count = await nativeTokenizer(text, images)
        tokenCounts.set(key, count)
        return count
    }
    const characterCounts = await countCharacterTokens(
        prepareCharacterTokenText(character, macros),
        { tokenizer, otherParticipantName: user.name }
    )
    const userCounts = await countCharacterTokens(prepareCharacterTokenText(user, macros), {
        tokenizer,
        otherParticipantName: character.name,
    })
    const instructCache: InstructTokenCache = {
        characterName: character.name,
        userName: user.name,
        system_prompt_length: await tokenizer(instruct.system_prompt),
        system_prefix_length: await tokenizer(instruct.system_prefix),
        system_suffix_length: await tokenizer(instruct.system_suffix),
        input_prefix_length: await tokenizer(instruct.input_prefix),
        input_suffix_length: await tokenizer(instruct.input_suffix),
        output_prefix_length: await tokenizer(instruct.output_prefix),
        output_suffix_length: await tokenizer(instruct.output_suffix),
        last_output_prefix_length: await tokenizer(instruct.last_output_prefix),
    }
    let maxContext: number
    if (transport.mode === 'local') maxContext = transport.local.session.config.context_length
    else {
        const modelContext = getNestedValue(
            transport.apiValues.model,
            transport.apiConfig.model.contextSizeParser ?? ''
        )
        maxContext =
            transport.apiConfig.model.useModelContextLength && Number.isInteger(modelContext)
                ? Math.min(samplers.max_length, modelContext as number)
                : samplers.max_length
    }
    const bypassContextLength = !!mmkv.getBoolean(AppSettings.BypassContextLength)
    const throughId = Chats.db.query.historyHints(chatId, { limit: 1 })[0]?.id ?? 0
    const summaryCutoff = Chats.db.query.historyCutoff(chatId, throughId)
    return {
        chatId,
        maxContext,
        throughId,
        summaryCutoff,
        ...transport,
        samplers,
        instruct,
        character,
        user,
        macros,
        textFilter,
        tokenizer,
        cache: { characterCounts, userCounts, instructCache },
        completionType,
        maxLength: Math.max(0, maxContext - samplers.genamt),
        bypassContextLength,
        continuationPrompt: useGenerationSettingsStore.getState().continuationPrompt,
        includeReasoning: mode === 'local' || completionType.type === 'textCompletions',
        dataSources: [],
        stopSequence:
            completionType.type === 'textCompletions'
                ? instruct.stop_sequence.map((stop) => applyMacros(stop, macros)).filter(Boolean)
                : [],
    }
}

function obtainRemoteSettings() {
    const connections = useConnectionStore.getState()
    const selected = connections.connections.find(
        (item) => item.id === connections.activeConnectionId
    )
    const template = connections.getTemplates().find((item) => item.name === selected?.configName)
    if (!selected || !template) throw new Error('No connection selected')
    return {
        mode: 'remote' as const,
        apiValues: { ...selected },
        apiConfig: {
            ...template,
            request: {
                ...template.request,
                completionType: { ...template.request.completionType },
            },
        },
    }
}
