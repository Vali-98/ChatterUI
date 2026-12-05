import type { CharacterCard, CharacterTokenCounts } from '@lib/state/characters'
import {
    defaultSystemPromptFormat,
    type InstructTokenCache,
    type InstructType,
} from '@lib/state/Instructs'
import { Logger } from '@lib/state/Logger'
import { getActiveMacros, replaceMacros } from '@lib/state/Macros'
import { applyMacros } from '@lib/utils/Macros'
import type { MacroValues } from '@lib/utils/Macros'

export const getSystemPrompt = ({
    instruct,
    user,
    character,
    userCounts,
    characterCounts,
    instructCache,
    usePrefix = true,
    useSuffix = true,
    macroValues = getActiveMacros(),
}: {
    instruct: InstructType
    user?: CharacterCard
    character?: CharacterCard
    userCounts: CharacterTokenCounts
    characterCounts: CharacterTokenCounts
    instructCache: InstructTokenCache
    usePrefix?: boolean
    useSuffix?: boolean
    macroValues?: MacroValues
}) => {
    let systemPrompt = instruct.prompt_format
    if (systemPrompt === undefined) {
        Logger.warn('System Prompt Format is undefined, falling back to default')
        systemPrompt = defaultSystemPromptFormat
    }
    if (systemPrompt === '') {
        Logger.warn('System Prompt Format is blank')
    }

    let systemPromptLength = 0
    const macros = [
        {
            macro: '{{system_prefix}}',
            value: (usePrefix && instruct.system_prefix) || '',
            length: usePrefix ? instructCache.system_prefix_length : 0,
        },
        {
            macro: '{{system_suffix}}',
            value: (useSuffix && instruct.system_suffix) || '',
            length: useSuffix ? instructCache.system_suffix_length : 0,
        },
        {
            macro: '{{system_prompt}}',
            value: instruct.system_prompt ?? '',
            length: instructCache.system_prompt_length,
        },
        {
            macro: '{{character_desc}}',
            value: replaceMacros(character?.description ?? '', macroValues),
            length: characterCounts.descriptionTokens,
        },
        {
            macro: '{{user_desc}}',
            value: replaceMacros(user?.description ?? '', macroValues),
            length: userCounts.descriptionTokens,
        },
        {
            macro: '{{personality}}',
            value: instruct.personality
                ? replaceMacros(character?.personality ?? '', macroValues)
                : '',
            length: instruct.personality ? characterCounts.personalityTokens : 0,
        },
        {
            macro: '{{scenario}}',
            value: instruct.scenario ? replaceMacros(character?.scenario ?? '', macroValues) : '',
            length: instruct.scenario ? characterCounts.scenarioTokens : 0,
        },
    ]
    const slots: Record<string, string> = {}
    const components: { key: string; tokens: number }[] = []
    macros.forEach((m) => {
        slots[m.macro.slice(2, -2)] = m.value
        const occurrences = systemPrompt.split(m.macro).length - 1
        systemPromptLength += m.length * occurrences
        components.push({ key: m.macro.slice(2, -2), tokens: m.length * occurrences })
    })
    systemPrompt = applyMacros(systemPrompt, { ...macroValues, ...slots })
    return { systemPrompt, systemPromptLength, components }
}
