import { defaultTemplates } from '../lib/engine/api/prebuiltTemplates'
import { createRequestSource } from '../lib/engine/dataSources/requestSource'
import type { DataSource, MetadataLoader } from '../lib/engine/dataSources/types'
import {
    buildContext,
    estimateContext,
    type ContextBuilderParams,
} from '../lib/engine/generation/contextBuilder'
import { getSystemPrompt } from '../lib/engine/promptFormat'
import type { CharacterCard } from '../lib/state/characters'
import { defaultInstructs } from '../lib/state/instructs/defaults'
import { Logger } from '../lib/state/logger'
import { mmkv } from '../lib/storage/mmkv'
import { FileOperations } from '../lib/utils/file'

jest.mock('../lib/state/instructs', () => ({ defaultSystemPromptFormat: '{{system_prompt}}' }))
jest.mock('../lib/state/logger', () => ({
    Logger: { info: jest.fn(), warn: jest.fn(), warnToast: jest.fn() },
}))
jest.mock('../lib/storage/mmkv', () => ({ mmkv: { getBoolean: jest.fn(() => false) } }))
jest.mock('../lib/state/macros', () => ({
    getActiveMacros: () => ({}),
    replaceMacros: (text: string) => text,
}))
jest.mock('../lib/utils/file', () => ({ FileOperations: { readBase64Async: jest.fn() } }))

beforeEach(() => {
    jest.clearAllMocks()
    jest.mocked(mmkv.getBoolean).mockReturnValue(false)
})

function parameters(): ContextBuilderParams {
    const counts = {
        descriptionTokens: 0,
        personalityTokens: 0,
        scenarioTokens: 0,
        exampleTokens: 0,
        otherParticipantName: '',
    }
    return {
        character: { name: 'Bot' } as CharacterCard,
        user: { name: 'User' } as CharacterCard,
        instruct: {
            ...defaultInstructs[0],
            system_prompt: 'base',
            prompt_format: '{{system_prompt}}',
            names: false,
            timestamp: false,
        },
        completionType: defaultTemplates[0].request.completionType,
        cache: {
            characterCounts: counts,
            userCounts: counts,
            instructCache: {
                characterName: 'Bot',
                userName: 'User',
                system_prompt_length: 4,
                system_prefix_length: 0,
                system_suffix_length: 0,
                input_prefix_length: 0,
                input_suffix_length: 0,
                output_prefix_length: 0,
                output_suffix_length: 0,
                last_output_prefix_length: 0,
            },
        },
        macros: { char: 'Bot', user: 'User' },
        tokenizer: async (text) => text.length,
        maxLength: 100,
        dataSources: [],
        textFilter: { sendFilteredText: true, filter: [] },
        messages: [
            { id: 1, role: 'user', content: 'old', tokens: 3 },
            { id: 2, role: 'assistant', content: 'new', tokens: 3 },
        ],
    }
}

const rows = (prompt: string | { role: string; [key: string]: unknown }[]) => {
    if (typeof prompt === 'string') throw new Error('Expected chat messages')
    return prompt
}

test('system prompt cache counts referenced slots and repeated occurrences', () => {
    const params = parameters()
    params.instruct.prompt_format = '{{system_prompt}}{{system_prompt}}{{character_desc}}'
    params.cache.characterCounts.descriptionTokens = 7
    params.cache.userCounts = { ...params.cache.userCounts, descriptionTokens: 99 }
    const result = getSystemPrompt({ ...params, ...params.cache, macroValues: params.macros })
    expect(result.systemPromptLength).toBe(15)
    expect(result.components.find((item) => item.key === 'user_desc')?.tokens).toBe(0)
})

test('system prompt allocation omits disabled personality and scenario', () => {
    const params = parameters()
    params.instruct.prompt_format = '{{personality}}{{scenario}}{{user_desc}}'
    params.instruct.personality = false
    params.instruct.scenario = false
    params.cache.characterCounts.personalityTokens = 40
    params.cache.characterCounts.scenarioTokens = 60
    params.cache.userCounts.descriptionTokens = 3
    const result = getSystemPrompt({ ...params, ...params.cache, macroValues: params.macros })
    expect(result.systemPromptLength).toBe(3)
})

test('context size and timing are logged while prompt output respects Print Context', async () => {
    const params = parameters()
    await buildContext(params)
    expect(Logger.info).toHaveBeenCalledWith('Approximate Context Size: 10')
    expect(Logger.info).toHaveBeenCalledWith(expect.stringMatching(/^\d+\.\d{2}ms$/))
    expect(Logger.info).not.toHaveBeenCalledWith('Input Context')
    jest.mocked(mmkv.getBoolean).mockReturnValue(true)
    const result = await buildContext(params)
    expect(Logger.info).toHaveBeenCalledWith('Input Context')
    expect(Logger.info).toHaveBeenCalledWith(JSON.stringify(result.prompt))
})

test('warns when no conversation messages fit the context', async () => {
    const params = parameters()
    params.maxLength = 6
    const result = await buildContext(params)
    expect(rows(result.prompt)).toEqual([{ role: 'system', content: 'base' }])
    expect(Logger.warnToast).toHaveBeenCalledTimes(1)
    expect(Logger.warn).toHaveBeenCalledWith(
        expect.stringContaining('No messages were added to the context.')
    )
})

test('history budgeting trusts provided counts without retokenizing message bodies', async () => {
    const params = parameters()
    params.maxLength = 20
    params.tokenizer = jest.fn(params.tokenizer)
    params.messages = [
        { id: 1, role: 'user', content: 'Saved message with an approximate count', tokens: 3 },
        { id: 2, role: 'assistant', content: 'Saved reply with an approximate count', tokens: 4 },
    ]
    const result = await buildContext(params)
    expect(result.included.map((item) => item.id)).toEqual([1, 2])
    expect(result.stats.total).toBe(11)
    for (const message of params.messages)
        expect(params.tokenizer).not.toHaveBeenCalledWith(message.content)
})

test.each([
    { type: 'image' as const, mime: 'image/png', enabled: true },
    { type: 'audio' as const, mime: 'audio/wav', enabled: true },
    { type: 'image' as const, mime: 'image/png', enabled: false },
    { type: 'audio' as const, mime: 'audio/wav', enabled: false },
])(
    'attachment-only $type survives the blank reply when enabled=$enabled',
    async ({ type, mime, enabled }) => {
        const params = parameters()
        jest.mocked(mmkv.getBoolean).mockReturnValue(true)
        params.completionType = {
            type: 'chatCompletions',
            systemRole: 'system',
            userRole: 'user',
            assistantRole: 'assistant',
            contentName: 'content',
            supportsImages: true,
            supportsAudio: true,
        }
        params.instruct.send_images = enabled
        params.instruct.send_audio = enabled
        params.messages = [
            {
                id: 1,
                role: 'user',
                content: '',
                tokens: 0,
                attachments: [
                    {
                        id: 1,
                        chat_entry_id: 1,
                        type,
                        mime_type: mime,
                        uri: 'file:///attachment',
                        name: 'attachment',
                        size: 1,
                    },
                ],
            },
            { id: 2, role: 'assistant', content: '', tokens: 0 },
        ]
        jest.mocked(FileOperations.readBase64Async).mockResolvedValue('DO_NOT_LOG_MEDIA')
        const result = await buildContext(params)
        expect(result.included.map((item) => item.id)).toEqual(enabled ? [1] : [])
        expect(FileOperations.readBase64Async).toHaveBeenCalledTimes(enabled ? 1 : 0)
        expect(JSON.stringify(jest.mocked(Logger.info).mock.calls)).not.toContain(
            'DO_NOT_LOG_MEDIA'
        )
        if (enabled)
            expect(rows(result.prompt).at(-1)).toMatchObject({
                role: 'user',
                content: [
                    { type: 'text', text: '' },
                    expect.objectContaining({
                        type: type === 'image' ? 'image_url' : 'input_audio',
                    }),
                ],
            })
    }
)

test('source matching sees chat history before any source insertions are applied', async () => {
    const params = parameters()
    const notes: DataSource = {
        name: 'author_notes',
        priority: 1,
        tokenBudget: 4,
        retrieve: async () => [
            {
                source: 'author_notes',
                content: 'Note',
                tokenLength: 4,
                position: { type: 'index', location: 0 },
            },
        ],
    }
    const lorebook: DataSource = {
        name: 'lorebook',
        priority: 2,
        tokenBudget: 0,
        retrieve: jest.fn(async (_params, messages) => {
            expect(messages.at(-1)?.content).toBe('new')
            expect(messages.map((item) => item.content)).not.toContain('Note')
            return []
        }),
    }
    params.dataSources = [notes, lorebook]
    const result = await buildContext(params)
    expect(lorebook.retrieve).toHaveBeenCalledTimes(1)
    expect(rows(result.prompt).at(-1)).toEqual({ role: 'user', content: 'Note' })
    expect(Logger.info).toHaveBeenCalledWith(
        '[DataSource:author_notes] inserted 4 tokens from author_notes'
    )
})

test('logs when an opportunistic source is skipped because history fills the budget', async () => {
    const params = parameters()
    params.maxLength = 10
    const source: DataSource = {
        name: 'lorebook',
        priority: 2,
        tokenBudget: 0,
        retrieve: jest.fn(async () => []),
    }
    params.dataSources = [source]
    await buildContext(params)
    expect(source.retrieve).not.toHaveBeenCalled()
    expect(Logger.info).toHaveBeenCalledWith('[DataSource:lorebook] skipped (no remaining budget)')
})

test('fixed before_system instructions reserve their cost before history fitting', async () => {
    const params = parameters()
    params.maxLength = 15
    params.dataSources = [
        await createRequestSource(params, 'summary', 'summarize', 'before_system'),
    ]
    const result = await buildContext(params)
    expect(rows(result.prompt)[0].content).toBe('summarize\nbase')
    expect(result.included).toHaveLength(0)
    expect(result.stats.total).toBe(14)
})

test('fixed title instruction cannot be dropped to make room for history', async () => {
    const params = parameters()
    params.maxLength = 12
    params.dataSources = [await createRequestSource(params, 'title', 'Title!', 'afterLast')]
    const result = await buildContext(params)
    expect(rows(result.prompt).at(-1)).toEqual({ role: 'user', content: 'Title!' })
    expect(result.included).toEqual([])
    expect(result.stats.total).toBe(10)
})

test('custom role and content names apply to assistant prefixes and continuation fallback', async () => {
    const params = parameters()
    params.completionType = {
        type: 'chatCompletions',
        systemRole: 'developer',
        userRole: 'human',
        assistantRole: 'model',
        contentName: 'body',
        endWithUserTurn: true,
    }
    params.continuationPrompt = 'Continue summary'
    params.dataSources = [
        await createRequestSource(params, 'draft', 'Partial memory', 'afterLast', 'assistant'),
    ]
    const result = await buildContext(params)
    expect(rows(result.prompt)[0]).toEqual({ role: 'developer', body: 'base' })
    expect(rows(result.prompt).slice(-2)).toEqual([
        { role: 'model', body: 'Partial memory' },
        { role: 'human', body: 'Continue summary' },
    ])
    expect(result.stats.total).toBeLessThanOrEqual(params.maxLength)
})

test('preflight reads metadata and does not execute content-dependent insertion sources', async () => {
    const params = parameters()
    const loadMetadata: MetadataLoader = jest.fn(async (before) =>
        before === Infinity ? [{ id: 2, role: 'assistant' as const, tokens: 20 }] : []
    )
    params.messages = undefined
    params.loadMetadata = loadMetadata
    params.loadMessages = jest.fn(async () => [])
    const source: DataSource = {
        name: 'lorebook',
        priority: 2,
        tokenBudget: 0,
        retrieve: jest.fn(async () => []),
    }
    params.dataSources = [source]
    const result = await estimateContext(params)
    expect(result.items[0].id).toBe(2)
    expect(params.loadMessages).not.toHaveBeenCalled()
    expect(source.retrieve).not.toHaveBeenCalled()
    expect(FileOperations.readBase64Async).not.toHaveBeenCalled()
})

test('text completions retain input/output formatting and the assistant continuation prefix', async () => {
    const params = parameters()
    params.tokenizer = jest.fn(params.tokenizer)
    params.completionType = { type: 'textCompletions' }
    params.instruct = {
        ...params.instruct,
        system_suffix: '|',
        input_prefix: 'U:',
        input_suffix: ';',
        output_prefix: 'A:',
        output_suffix: ';',
        last_output_prefix: 'A:',
        wrap: false,
    }
    const result = await buildContext(params)
    expect(result.prompt).toBe('base|U:old;A:new')
    expect(params.tokenizer).not.toHaveBeenCalledWith(result.prompt)
})

test('source order is retained when multiple before_system contributions are prepended', async () => {
    const params = parameters()
    params.dataSources = [
        await createRequestSource(params, 'first', 'first', 'before_system'),
        await createRequestSource(params, 'second', 'second', 'before_system'),
    ]
    expect(rows((await buildContext(params)).prompt)[0].content).toBe('first\nsecond\nbase')
})

test('an oversized system prompt is preserved with a warning', async () => {
    const params = parameters()
    params.maxLength = 5
    params.instruct.system_prompt = 'Required system instruction'
    const result = await buildContext(params)
    expect(rows(result.prompt)[0].content).toBe('Required system instruction')
    expect(result.included).toHaveLength(0)
    expect(Logger.warnToast).toHaveBeenCalled()
})

test('text rendering preserves collected history without a second fitting pass', async () => {
    const params = parameters()
    params.tokenizer = jest.fn(params.tokenizer)
    params.maxLength = 12
    params.completionType = { type: 'textCompletions' }
    params.instruct = {
        ...params.instruct,
        system_suffix: '|',
        input_prefix: 'U:',
        input_suffix: ';',
        output_prefix: 'A:',
        output_suffix: ';',
        last_output_prefix: 'A:',
        wrap: false,
    }
    const result = await buildContext(params)
    expect(result.prompt).toBe('base|U:old;A:new')
    expect(result.included.map((item) => item.id)).toEqual([1, 2])
    expect(params.tokenizer).not.toHaveBeenCalledWith(result.prompt)
    expect(result.stats.total).toBeLessThanOrEqual(params.maxLength)
})

test('reserved ordinary sources still omit content that exceeds the available context', async () => {
    const params = parameters()
    params.maxLength = 10
    const source: DataSource = {
        name: 'author_notes',
        priority: 1,
        tokenBudget: 4,
        retrieve: async () => [
            {
                source: 'author_notes',
                content: 'Oversized note content',
                tokenLength: 22,
                position: { type: 'index', location: 0 },
            },
        ],
    }
    params.dataSources = [source]
    const result = await buildContext(params)
    expect(JSON.stringify(result.prompt)).not.toContain('Oversized note content')
    expect(result.stats.total).toBeLessThanOrEqual(params.maxLength)
})
