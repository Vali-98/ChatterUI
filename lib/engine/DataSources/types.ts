import type { CharacterCard, CharacterTokenCounts } from '@lib/state/characters'
import type { ChatMessage } from '@lib/state/chat/types'
import type { InstructType, InstructTokenCache } from '@lib/state/Instructs'
import type { MacroValues } from '@lib/utils/Macros'

export type SourceContext = {
    character: CharacterCard
    user: CharacterCard
    instruct: InstructType
    macros?: MacroValues
    tokenizer: (text: string, media?: string[]) => number | Promise<number>
    cache: {
        characterCounts: CharacterTokenCounts
        userCounts: CharacterTokenCounts
        instructCache: InstructTokenCache
    }
}

export type ContextMessage = {
    role: 'user' | 'assistant'
    content: string
}

export type DataSourceResult = {
    content: string
    source: string // for debugging
    tokenLength: number
    role?: 'user' | 'assistant'
    position:
        | {
              type: 'relative'
              location: 'afterLast' | 'beforeLast' | 'afterSystem' | 'before_system'
          }
        | {
              type: 'index'
              location: number // if greater than context length, simply insert at start of conversation
          }
}

export type DataSource = {
    retrieve: (
        params: SourceContext,
        messages: ContextMessage[],
        maxLength: number,
        currentLength: number,
        tokenBudget: number,
        lastMessageReached: boolean
    ) => Promise<DataSourceResult[]>
    tokenBudget: number // if 0, opportunistic, otherwise reserve context for addition, passed into retrieve()
    priority: number // 0 = highest
    name: string // for debugging
}

export type ContextReplacement = {
    id: number
    startEntryId: number
    endEntryId: number
    content: string
    tokenLength: number
    source: string
    summarizedMessages: number
    rawHistory: number
}

export type ReplacementDataSource = {
    name: string
    type: 'replace'
    retrieve: () => ContextReplacement[]
}

export type ContextRange = { startEntryId: number; endEntryId: number }

export type MessageMetadata = {
    id: number
    role: 'user' | 'assistant'
    tokens: number
    nameTokens?: number
    imageTokens?: number
    replacement?: ContextReplacement
}

export type ContextItem = MessageMetadata & {
    content: string
    name?: string
    date?: Date
    reasoning?: string
    attachments?: ChatMessage['attachments']
}

export type MetadataLoader = (
    beforeId: number,
    excludeRanges: ContextRange[]
) => Promise<MessageMetadata[]>
export type MessageLoader = (ids: number[]) => Promise<ContextItem[]>
