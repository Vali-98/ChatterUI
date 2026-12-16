import type { ChatSummary } from '../db/schema'
import { AppSettings } from '../lib/constants/appSettings'
import { defaultSamplerConfig } from '../lib/constants/samplerData'
import type { APIRequestParams, CompletionReason } from '../lib/engine/api/builder'
import { useConnectionStore } from '../lib/engine/api/connectionStore'
import { defaultTemplates } from '../lib/engine/api/prebuiltTemplates'
import { buildRequest } from '../lib/engine/api/requestBuilder'
import { getDataSources } from '../lib/engine/dataSources'
import type { ContextItem } from '../lib/engine/dataSources/types'
import { obtainFields } from '../lib/engine/generation/fields'
import type { CompletionRequest } from '../lib/engine/generation/flow/completion'
import { generateCompletion } from '../lib/engine/generation/flow/completion'
import {
    generateSummary,
    continueSummary,
    consolidateSummaries,
} from '../lib/engine/generation/flow/summary'
import { generateTitle } from '../lib/engine/generation/flow/title'
import type { Generation } from '../lib/engine/generation/store'
import { useGenerationQueue } from '../lib/engine/generation/store'
import { localRuntime, useLocalRuntime } from '../lib/engine/local/runtime'
import { selectLocalModel } from '../lib/engine/local/selection'
import { restoreLocalSession, saveLocalSession } from '../lib/engine/local/sessions'
import { Tokenizer } from '../lib/engine/tokenizer'
import { Characters } from '../lib/state/characters'
import { buildBlankCharacterCard } from '../lib/state/characters/schema'
import { Chats, type ChatMessage } from '../lib/state/chat'
import { acquireChatLease, releaseChatLease, useChatAccessState } from '../lib/state/chat/access'
import { Instructs } from '../lib/state/instructs'
import { defaultInstructs } from '../lib/state/instructs/defaults'
import { getCurrentSampler } from '../lib/state/samplerStore'
import { mmkv } from '../lib/storage/mmkv'
import {
    deleteSummary,
    saveSummary,
    prepareSummary,
    startSummaryDraft,
} from '../lib/summaries/actions'
import { createSummaryDraft, getSummary } from '../lib/summaries/db'
import { useSummarySettingsStore, type SummarySettings } from '../lib/summaries/settingsStore'
import { startTTSSession, appendTTSText, finishTTSSource } from '../lib/tts/player'
import { useTTSSettingsStore } from '../lib/tts/settingsStore'

jest.mock('../lib/background/service', () => ({
    runBackgroundTask: (run: () => Promise<void>) => run(),
}))
jest.mock('expo-application', () => ({ nativeApplicationVersion: 'test' }))
jest.mock('../lib/engine/api/requestBuilder', () => ({
    buildRequest: jest.fn(async (params) => {
        const id = mockRequests.push(params) - 1
        return { request: id }
    }),
}))
jest.mock('../lib/engine/streamFetch', () => ({
    StreamFetch: class {
        onEvent = (_event: string) => {}
        onError = () => {}
        setOnEvent(callback: (event: string) => void) {
            this.onEvent = callback
        }
        setOnError(callback: () => void) {
            this.onError = callback
        }
        abort() {}
        async start(options: { body: string }) {
            const params = mockRequests[JSON.parse(options.body).request]
            await mockRespond(
                {
                    ...params,
                    onData: (output) => {
                        const text = output.type === 'text' ? output.content : undefined
                        const reasoning = output.type === 'reasoning' ? output.content : undefined
                        this.onEvent(
                            JSON.stringify({
                                reasoning,
                                choices: [{ delta: { content: text, reasoning } }],
                            })
                        )
                    },
                    onFinishReason: (reason) =>
                        this.onEvent(JSON.stringify({ choices: [{ finish_reason: reason }] })),
                },
                (reason) => {
                    if (reason === 'failed') this.onError()
                }
            )
        }
    },
}))
jest.mock('../lib/engine/api/connectionStore', () => ({
    useConnectionStore: { getState: jest.fn() },
}))
jest.mock('../lib/engine/dataSources', () => ({ getDataSources: jest.fn(async () => []) }))
jest.mock('../lib/engine/tokenizer', () => ({
    Tokenizer: { useTokenizerState: { getState: jest.fn() } },
}))
jest.mock('../lib/hooks/TextFilter', () => ({
    useTextFilterStore: { getState: () => ({ sendFilteredText: true, filter: [] }) },
}))
jest.mock('../lib/state/appMode', () => ({
    useAppModeStore: { getState: () => ({ appMode: mockMode }) },
}))
jest.mock('../components/views/Alert', () => ({ __esModule: true, default: { alert: jest.fn() } }))
jest.mock('../lib/state/components/alert', () => ({
    useAlertStore: { getState: () => ({ props: {}, hide: jest.fn() }) },
}))
jest.mock('../lib/engine/local/selection', () => ({ selectLocalModel: jest.fn() }))
jest.mock('../lib/engine/local/runtime', () => ({
    localRuntime: { load: jest.fn(), complete: jest.fn() },
    useLocalRuntime: { getState: jest.fn() },
    countLocalTokens: async (_session: unknown, text: string) => Math.ceil(text.length / 4),
}))
jest.mock('../lib/engine/local/preferences', () => ({
    useLocalPreferences: {
        getState: () => ({
            config: { context_length: 1024, threads: 2 },
            warnOnKVMismatch: true,
            fallbackModelId: 9,
        }),
    },
}))
jest.mock('../lib/engine/local/sessions', () => ({
    restoreLocalSession: jest.fn(async () => true),
    saveLocalSession: jest.fn(async () => {}),
}))
jest.mock('../lib/state/characters', () => ({
    Characters: { db: { live: { card: jest.fn() } }, useUserStore: { getState: jest.fn() } },
}))
jest.mock('../lib/state/chat', () => ({
    Chats: {
        actions: { saveGeneratedReply: jest.fn(), createTurn: jest.fn() },
        useChatState: { getState: () => ({ id: mockChatId }) },
        db: {
            query: {
                chatRow: jest.fn(),
                swipe: jest.fn(),
                reasoning: jest.fn(),
                chatName: jest.fn(),
                swipeContext: jest.fn(),
                historyHints: jest.fn(),
                historyStats: jest.fn(),
                historyCutoff: jest.fn(),
            },
            live: { historyPage: jest.fn(), message: jest.fn() },
            update: { chat: jest.fn() },
        },
    },
}))
jest.mock('../lib/state/chat/db', () => ({
    loadMessageMetadata: (chatId: number, options: object) =>
        require('../lib/state/chat')
            .Chats.db.query.historyHints(chatId, options)
            .map((item: { id: number; is_user: boolean; tokens: number }) => ({
                ...item,
                role: item.is_user ? 'user' : 'assistant',
            })),
    loadMessages: (chatId: number, ids: number[]) =>
        require('../lib/state/chat')
            .Chats.db.live.historyPage(chatId, { entryIds: ids, limit: ids.length })
            .sync()
            .map((message: ChatMessage) => ({
                id: message.id,
                role: message.is_user ? 'user' : 'assistant',
                content: message.swipes[0].swipe,
                tokens: message.swipes[0].token_length ?? 0,
                attachments: message.attachments,
            })),
}))
jest.mock('../lib/state/generationSettingsStore', () => ({
    useGenerationSettingsStore: { getState: () => ({ continuationPrompt: 'Continue' }) },
}))
jest.mock('../lib/state/chat/notifications', () => ({ notifyGenerationComplete: jest.fn() }))
jest.mock('../lib/state/instructs', () => ({
    ...jest.requireActual('../lib/state/instructs/defaults'),
    Instructs: { useInstruct: { getState: jest.fn() } },
}))
jest.mock('../lib/state/samplerStore', () => ({ getCurrentSampler: jest.fn() }))
jest.mock('../lib/state/logger', () => ({
    Logger: { stackTrace: jest.fn(), warn: jest.fn(), info: jest.fn(), error: jest.fn() },
}))
jest.mock('../lib/state/macros', () => ({
    getActiveMacros: () => ({}),
    replaceMacros: (text: string) => text,
}))
jest.mock('../lib/utils/file', () => ({ FileOperations: { readBase64Async: jest.fn() } }))
jest.mock('../lib/storage/mmkv', () => ({ mmkv: { getBoolean: jest.fn(() => false) } }))
jest.mock('../lib/tts/player', () => ({
    appendTTSText: jest.fn(),
    finishTTSSource: jest.fn(),
    startTTSSession: jest.fn(),
}))
jest.mock('../lib/tts/settingsStore', () => ({
    useTTSSettingsStore: { getState: jest.fn() },
}))
jest.mock('../lib/queries/databaseQuery', () => ({
    createDatabaseQueryObserver: () => ({ subscribe: () => () => {} }),
}))
jest.mock('../lib/summaries/settingsStore', () => ({
    useSummarySettingsStore: { getState: jest.fn() },
}))
jest.mock('../lib/summaries/db', () => ({
    summaryList: () => ({ all: () => mockSummaries }),
    getSummary: (id: number) => mockSummaries.find((item) => item.id === id),
    summaryIdentity: (id: number) => ({ id }),
    summaryInputList: (id: number) => ({
        all: () => mockSummaries.filter((item) => mockInputs.get(id)?.includes(item.id)),
    }),
    createSummaryDraft: jest.fn((chatId: number, sources: ChatMessage[], replacesId?: number) => {
        const draft = summary(mockSummaries.length + 1, sources[0].id, sources.at(-1)!.id, '')
        Object.assign(draft, { chat_id: chatId, status: 'draft', replaces_id: replacesId ?? null })
        mockSummaries.push(draft)
        return draft
    }),
    resetSummaryDraft: jest.fn((id: number) => mockSummaries.find((item) => item.id === id)),
    createConsolidationDraft: jest.fn((chatId: number, ids: number[]) => {
        const sources = mockSummaries.filter((item) => ids.includes(item.id))
        const draft = summary(
            mockSummaries.length + 1,
            sources[0].start_entry_id,
            sources.at(-1)!.end_entry_id,
            ''
        )
        Object.assign(draft, { chat_id: chatId, kind: 'consolidation', status: 'draft' })
        mockSummaries.push(draft)
        mockInputs.set(draft.id, ids)
        return draft
    }),
    resetConsolidationDraft: jest.fn((id: number) => mockSummaries.find((item) => item.id === id)),
    updateSummary: (id: number, changes: Partial<ChatSummary>) => {
        const row = mockSummaries.find((item) => item.id === id)
        if (row) Object.assign(row, changes)
    },
    acceptSummary: jest.fn((id: number) => {
        const row = mockSummaries.find((item) => item.id === id)!
        for (const old of mockSummaries)
            if (
                old.id !== id &&
                old.status === 'accepted' &&
                old.start_entry_id <= row.end_entry_id &&
                old.end_entry_id >= row.start_entry_id
            )
                old.status = 'replaced'
        row.status = 'accepted'
    }),
    deleteSummary: (id: number) => {
        mockSummaries = mockSummaries.filter((item) => item.id !== id)
    },
}))

const summary = (id: number, start: number, end: number, content: string): ChatSummary => ({
    id,
    chat_id: 1,
    content,
    kind: 'history',
    status: 'accepted',
    enabled: true,
    source_changed: false,
    notice_dismissed: false,
    start_entry_id: start,
    end_entry_id: end,
    eligible_end_id: 0,
    replaces_id: null,
    attempt_count: 0,
    error: null,
    created_at: 0,
})
const message = (id: number, text: string, user = id % 2 === 1): ChatMessage => ({
    id,
    chat_id: 1,
    is_user: user,
    name: user ? 'User' : 'Bot',
    order: id,
    swipe_id: id,
    attachments: [],
    swipes: [
        {
            id,
            entry_id: id,
            swipe: text,
            active: true,
            token_length: Math.ceil(text.length / 4),
            reset_length: null,
            timings: null,
            send_date: new Date(),
            gen_started: new Date(),
            gen_finished: new Date(),
        },
    ],
})
let mockSummaries: ChatSummary[] = []
let mockMode: 'local' | 'remote' = 'remote'
let mockChatId = 1
const mockInputs = new Map<number, number[]>()
let messages: ChatMessage[]
let settings: SummarySettings
const mockRequests: APIRequestParams[] = []
let mockRespond: (
    params: APIRequestParams,
    finish: (reason: CompletionReason) => void
) => Promise<void>
const reply: CompletionRequest = { swipeId: 8, start: { text: 0, reasoning: 0 } }

beforeEach(() => {
    jest.clearAllMocks()
    mockMode = 'remote'
    mockChatId = 1
    jest.mocked(useTTSSettingsStore.getState).mockReturnValue({ enabled: false } as never)
    mockRequests.length = 0
    mockSummaries = []
    mockInputs.clear()
    useGenerationQueue.setState({ generations: {} })
    useChatAccessState.setState({ leases: {} })
    messages = [
        message(1, 'Earlier user facts. '.repeat(8)),
        message(2, 'Earlier answer. '.repeat(8)),
        message(3, 'New user facts. '.repeat(8)),
        message(4, 'New answer. '.repeat(8)),
        message(5, 'Recent user message'),
        message(6, 'Recent answer'),
        message(7, 'Current question'),
        message(8, ''),
    ]
    settings = {
        enabled: true,
        autoGenerate: false,
        autoContinueDrafts: false,
        consolidateSummaries: false,
        consolidationThreshold: 50,
        autoThreshold: 80,
        autoMinHistory: 10,
        autoMaxCoverage: 50,
        maxOutputTokens: 64,
        prompt: 'Summarize the new facts.',
        consolidationPrompt: 'Combine the earlier summaries.',
        warnOnSourceChanges: true,
    }
    jest.mocked(useSummarySettingsStore.getState).mockReturnValue({
        ...settings,
        update: jest.fn(),
    })
    jest.mocked(useSummarySettingsStore.getState).mockImplementation(() => ({
        ...settings,
        update: jest.fn(),
    }))
    const template = structuredClone(defaultTemplates[0])
    template.request.reasoningParsePattern = ['reasoning']
    jest.mocked(useConnectionStore.getState).mockReturnValue({
        activeConnectionId: 1,
        connections: [{ ...template.defaultValues, id: 1, configName: template.name }],
        getTemplates: () => [template],
    } as never)
    jest.mocked(Characters.db.live.card).mockReturnValue({
        sync: () => ({ ...buildBlankCharacterCard('Bot').data, id: 1, links: [] }),
    } as never)
    jest.mocked(Characters.useUserStore.getState).mockReturnValue({
        card: { ...buildBlankCharacterCard('User').data, id: 2 },
    } as never)
    jest.mocked(Tokenizer.useTokenizerState.getState).mockReturnValue({
        getTokenCount: async (text: string) => Math.ceil(text.length / 4),
    } as never)
    jest.mocked(Instructs.useInstruct.getState).mockReturnValue({
        data: {
            ...defaultInstructs[0],
            system_prompt: 'Reply normally.',
            prompt_format: '{{system_prompt}}',
            names: false,
            timestamp: false,
            examples: false,
        },
    } as never)
    jest.mocked(getCurrentSampler).mockReturnValue({
        ...defaultSamplerConfig,
        max_length: 1024,
        genamt: 128,
    })
    jest.mocked(mmkv.getBoolean).mockReturnValue(false)
    jest.mocked(Chats.db.query.chatRow).mockReturnValue({ character_id: 1 } as never)
    jest.mocked(Chats.db.query.chatName).mockReturnValue('New Chat')
    jest.mocked(Chats.db.query.historyCutoff).mockReturnValue(4)
    jest.mocked(Chats.db.query.swipeContext).mockImplementation(() => ({
        chat_id: 1,
        character_id: 1,
        character_name: 'Bot',
    }))
    jest.mocked(Chats.db.query.swipe).mockImplementation(
        (id) => messages.find((item) => item.id === id)?.swipes[0]
    )
    jest.mocked(Chats.db.live.message).mockImplementation(
        (id) => ({ sync: () => messages.find((item) => item.id === id) }) as never
    )
    jest.mocked(Chats.db.query.historyHints).mockImplementation((_chatId, options) =>
        messages
            .filter(
                (item) =>
                    item.id < (options.beforeId ?? Infinity) &&
                    item.id <= (options.throughId ?? Infinity) &&
                    item.id >= (options.fromId ?? 0) &&
                    !options.excludeRanges?.some(
                        (range) => item.id >= range.start_entry_id && item.id <= range.end_entry_id
                    )
            )
            .sort((a, b) => b.id - a.id)
            .slice(0, options.limit)
            .map((item) => ({
                id: item.id,
                is_user: item.is_user,
                tokens: item.swipes[0].token_length ?? Math.ceil(item.swipes[0].swipe.length / 4),
                nameTokens: 1,
                imageTokens: 0,
            }))
    )
    jest.mocked(Chats.db.live.historyPage).mockImplementation(
        (_id, options) =>
            ({
                sync: () => messages.filter((item) => options.entryIds?.includes(item.id)),
            }) as never
    )
    jest.mocked(Chats.db.query.historyStats).mockImplementation((_id, options = {}) => {
        const rows = messages.filter(
            (item) => item.id >= (options.fromId ?? 0) && item.id <= (options.throughId ?? Infinity)
        )
        return {
            messageCount: rows.length,
            tokens: rows.reduce((sum, row) => sum + (row.swipes[0].token_length ?? 0), 0),
            imageTokens: 0,
            nameTokens: 0,
            userCount: 0,
        }
    })
    jest.mocked(Chats.actions.saveGeneratedReply).mockImplementation(async (_chatId, id, text) => {
        messages.find((item) => item.id === id)!.swipes[0].swipe = text
        return messages.find((item) => item.id === id)!.swipes[0]
    })
    mockRespond = async (params, finish) => {
        params.onData({ type: 'text', content: 'Short output' })
        finish('completed')
    }
})

async function runOperation(run: (operation: Generation) => Promise<void>) {
    const operation = useGenerationQueue.getState().reserve(1)!
    try {
        await run(operation)
    } finally {
        useGenerationQueue.getState().finish(operation)
    }
}
const run = (request: CompletionRequest = reply) =>
    runOperation(async (operation) => generateCompletion(operation, await obtainFields(1), request))
const runSummary = () =>
    runOperation(async (operation) => generateSummary(operation, await obtainFields(1)))
const runContinuation = (id: number) =>
    runOperation(async (operation) => continueSummary(operation, await obtainFields(1), id))
const runConsolidation = (ids: number[]) =>
    runOperation(async (operation) => consolidateSummaries(operation, await obtainFields(1), ids))

const payload = (index = 0) => JSON.stringify(jest.mocked(buildRequest).mock.calls[index][0].prompt)

function localModel() {
    mockMode = 'local'
    const session = {
        model: { id: 9, name: 'Local model' },
        config: { context_length: 1024, threads: 2 },
        context: {
            model: { metadata: {} },
            isMultimodalEnabled: async () => false,
            getFormattedChat: jest.fn(async (messages: unknown[]) => ({
                type: 'jinja',
                prompt: JSON.stringify(messages),
                thinking_forced_open: false,
            })),
            detokenize: jest.fn(async () => '<end>'),
        },
    } as unknown as Awaited<ReturnType<typeof localRuntime.load>>
    jest.mocked(useLocalRuntime.getState).mockReturnValue({ session })
    jest.mocked(selectLocalModel).mockResolvedValue(session.model)
    jest.mocked(localRuntime.load).mockResolvedValue(session)
    jest.mocked(localRuntime.complete).mockImplementation(async (_session, _payload, options) => {
        options.onToken('Short output')
        return { text: 'Short output', timings: { predicted_n: 2 }, stopped_limit: 0 } as never
    })
    jest.mocked(mmkv.getBoolean).mockImplementation(
        (key) => key === AppSettings.UseModelTemplate || key === AppSettings.SaveLocalKV
    )
    return session
}

test('manual local summaries autoload through reply selection rules without requiring an API connection or overwriting chat KV', async () => {
    const session = localModel()
    jest.mocked(useLocalRuntime.getState).mockReturnValue({ session: undefined })
    jest.mocked(useConnectionStore.getState).mockImplementation(() => {
        throw new Error('Must not read remote connection')
    })
    await runSummary()
    expect(selectLocalModel).toHaveBeenCalledWith({
        loaded: undefined,
        linkedId: undefined,
        autoLoad: false,
        fallbackId: 9,
    })
    expect(localRuntime.load).toHaveBeenCalledWith(session.model, expect.anything(), 1)
    expect(getSummary(1)?.status).toBe('accepted')
    expect(restoreLocalSession).not.toHaveBeenCalled()
    expect(saveLocalSession).not.toHaveBeenCalled()
    expect(buildRequest).not.toHaveBeenCalled()
})

test('local reply, timings and title use the same model while only the reply saves KV', async () => {
    const session = localModel()
    jest.mocked(mmkv.getBoolean).mockReturnValue(true)
    let call = 0
    jest.mocked(localRuntime.complete).mockImplementation(async (_session, _payload, options) => {
        const text =
            call++ === 0
                ? '<think>Private reasoning</think>The reply'
                : '<think>Private title reasoning</think>A title'
        options.onToken(text)
        return { text, timings: { predicted_n: 5 }, stopped_limit: 0 } as never
    })
    await run()
    expect(localRuntime.complete).toHaveBeenCalledTimes(2)
    expect(Chats.actions.saveGeneratedReply).toHaveBeenCalledWith(
        1,
        8,
        'The reply',
        expect.objectContaining({
            reasoning: 'Private reasoning',
            timings: { predicted_n: 5 },
        })
    )
    expect(Chats.db.update.chat).toHaveBeenCalledWith(1, { name: 'A Title' }, expect.anything())
    expect(restoreLocalSession).toHaveBeenCalledTimes(1)
    expect(saveLocalSession).toHaveBeenCalledTimes(1)
    expect(
        jest.mocked(localRuntime.complete).mock.calls.every(([model]) => model === session)
    ).toBe(true)
    expect(buildRequest).not.toHaveBeenCalled()
})

test('local automatic summaries finish before the reply without saving summary context to KV', async () => {
    localModel()
    settings.autoGenerate = true
    settings.autoThreshold = 1
    settings.autoMinHistory = 1
    settings.autoMaxCoverage = 100
    await run()
    expect(localRuntime.complete).toHaveBeenCalledTimes(2)
    expect(
        jest.mocked(localRuntime.complete).mock.calls.map(([, payload]) => payload.n_predict)
    ).toEqual([64, 128])
    expect(getSummary(1)?.status).toBe('accepted')
    expect(Chats.actions.saveGeneratedReply).toHaveBeenCalledTimes(1)
    expect(restoreLocalSession).toHaveBeenCalledTimes(1)
    expect(saveLocalSession).toHaveBeenCalledTimes(1)
})

test('local cancellation saves partial text, skips KV saving and releases the chat', async () => {
    localModel()
    jest.mocked(localRuntime.complete).mockImplementationOnce(
        async (_session, _payload, options) => {
            options.onToken('Partial text')
            useGenerationQueue.getState().cancel(1)
            return { text: 'Partial text', timings: { predicted_n: 2 } } as never
        }
    )
    await expect(run()).rejects.toThrow()
    expect(Chats.actions.saveGeneratedReply).toHaveBeenCalledWith(
        1,
        8,
        'Partial text',
        expect.anything()
    )
    expect(saveLocalSession).not.toHaveBeenCalled()
    expect(useChatAccessState.getState().leases).toEqual({})
    expect(useGenerationQueue.getState().generations).toEqual({})
})

test('a failed local request discards its streamed output and preserves the saved reply', async () => {
    localModel()
    jest.mocked(localRuntime.complete).mockImplementationOnce(
        async (_session, _payload, options) => {
            options.onToken('Uncommitted text')
            throw new Error('Native failed')
        }
    )
    await expect(run()).rejects.toThrow('Native failed')
    expect(Chats.actions.saveGeneratedReply).not.toHaveBeenCalled()
    expect(saveLocalSession).not.toHaveBeenCalled()
    expect(useGenerationQueue.getState().generations).toEqual({})
})

test('a local summary stopped at its output limit keeps its draft and releases the model', async () => {
    localModel()
    jest.mocked(localRuntime.complete).mockImplementationOnce(
        async (_session, _payload, options) => {
            options.onToken('Unfinished memory')
            return {
                text: 'Unfinished memory',
                timings: { predicted_n: 64 },
                stopped_limit: 1,
            } as never
        }
    )
    await expect(runSummary()).rejects.toThrow('Output limit reached')
    expect(getSummary(1)).toMatchObject({
        status: 'draft',
        content: 'Unfinished memory',
        error: { reason: 'output_limit' },
    })
    expect(saveLocalSession).not.toHaveBeenCalled()
    expect(useGenerationQueue.getState().generations).toEqual({})
})

test('reply is saved before the title and tagged reasoning cannot leak into the title', async () => {
    jest.mocked(mmkv.getBoolean).mockImplementation((key) => key === AppSettings.AutoGenerateTitle)
    let index = 0
    mockRespond = async (params, finish) => {
        if (index++ === 0) params.onData({ type: 'text', content: 'The reply' })
        else {
            expect(Chats.actions.saveGeneratedReply).toHaveBeenCalledTimes(1)
            params.onData({ type: 'reasoning', content: 'Native thoughts' })
            params.onData({ type: 'text', content: '<thi' })
            params.onData({ type: 'text', content: 'nk>Hidden thoughts</think>Project Notes' })
        }
        finish('completed')
    }
    await run()
    expect(payload(1)).toContain('The reply')
    expect(payload(1)).toContain('Generate a short 2-4 word title')
    expect(Chats.db.update.chat).toHaveBeenCalledWith(
        1,
        { name: 'Project Notes' },
        expect.anything()
    )
    expect(Chats.actions.saveGeneratedReply).toHaveBeenCalledWith(
        1,
        8,
        'The reply',
        expect.objectContaining({ reasoning: '' })
    )
    expect(useGenerationQueue.getState().generations).toEqual({})
    expect(useChatAccessState.getState().leases).toEqual({})
})

test('summary A is background; summary B covers only the uncovered messages and protects recent turns', async () => {
    mockSummaries.push(summary(1, 1, 2, 'Existing memory A'))
    await runSummary()
    expect(payload()).toContain('Existing memory A')
    expect(payload()).toContain('New user facts')
    expect(payload()).not.toContain('Earlier user facts')
    expect(payload()).not.toContain('Recent user message')
    const prompt = jest.mocked(buildRequest).mock.calls[0][0].prompt as {
        role: string
        content: string
    }[]
    expect(prompt[0].content).toBe(`${settings.prompt}\nReply normally.`)
    expect(prompt.find((item) => item.content.includes('Existing memory A'))?.role).toBe('user')
    expect(createSummaryDraft).toHaveBeenCalledWith(1, messages.slice(2, 4), undefined)
    expect(getSummary(1)?.status).toBe('accepted')
    expect(getSummary(2)).toMatchObject({
        start_entry_id: 3,
        end_entry_id: 4,
        status: 'accepted',
        content: 'Short output',
    })
    expect(getDataSources).not.toHaveBeenCalled()
    expect(Chats.actions.saveGeneratedReply).not.toHaveBeenCalled()
})

test.each(['OpenAI', 'Google AI Studio'])(
    'summary continuation retains assistant draft and provider fallback for %s',
    async (name) => {
        const template = defaultTemplates.find((item) => item.name === name)!
        const connections = useConnectionStore.getState()
        connections.getTemplates = () => [template]
        connections.connections[0].configName = name
        const draft = summary(1, 1, 2, 'Existing draft ')
        draft.status = 'draft'
        mockSummaries.push(draft)
        await runContinuation(1)
        const prompt = jest.mocked(buildRequest).mock.calls[0][0].prompt as {
            role: string
            content: string
        }[]
        expect(prompt).toContainEqual({ role: 'assistant', content: 'Existing draft ' })
        if (name === 'Google AI Studio')
            expect(prompt.at(-1)).toMatchObject({
                role: 'user',
                content: expect.stringContaining('Continue'),
            })
        else expect(prompt.at(-1)?.role).toBe('assistant')
        expect(getSummary(1)?.content).toBe('Existing draft Short output')
    }
)

test('automatic summary runs before reply, updates replacements, and leaves reply settings unchanged', async () => {
    settings.autoGenerate = true
    settings.autoThreshold = 1
    settings.autoMinHistory = 1
    settings.autoMaxCoverage = 100
    await run()
    expect(buildRequest).toHaveBeenCalledTimes(2)
    expect(payload()).toContain('Summarize the new facts')
    expect(payload(1)).toContain('Summary of earlier conversation')
    expect(payload(1)).not.toContain('Earlier user facts')
    expect(jest.mocked(buildRequest).mock.calls[0][0].samplers.genamt).toBe(64)
    expect(jest.mocked(buildRequest).mock.calls[1][0].samplers.genamt).toBe(128)
    expect(jest.mocked(buildRequest).mock.calls[1][0].instruct.system_prompt).toBe(
        'Reply normally.'
    )
})

test('failed generation preserves saved reply and releases the chat', async () => {
    messages[7].swipes[0].swipe = 'Saved reply'
    mockRespond = async (params, finish) => {
        params.onData({ type: 'text', content: 'Incomplete' })
        finish('failed')
    }
    await expect(run()).rejects.toThrow('Generation failed')
    expect(Chats.actions.saveGeneratedReply).not.toHaveBeenCalled()
    expect(messages[7].swipes[0].swipe).toBe('Saved reply')
    expect(useChatAccessState.getState().leases).toEqual({})
})

test('cancellation flushes and saves partial reply output', async () => {
    mockRespond = async (params, finish) => {
        params.onData({ type: 'text', content: 'Partial<thi' })
        useGenerationQueue.getState().cancel(1)
        finish('cancelled')
    }
    await expect(run()).rejects.toThrow()
    expect(Chats.actions.saveGeneratedReply).toHaveBeenCalledWith(
        1,
        8,
        'Partial<thi',
        expect.anything()
    )
    expect(useChatAccessState.getState().leases).toEqual({})
})

test('a failed database save is not retried and releases capacity', async () => {
    jest.mocked(Chats.actions.saveGeneratedReply).mockRejectedValueOnce(new Error('Write failed'))
    await expect(run()).rejects.toThrow('Write failed')
    expect(Chats.actions.saveGeneratedReply).toHaveBeenCalledTimes(1)
    expect(useGenerationQueue.getState().generations).toEqual({})
})

test('Stop during saving preserves the reply and prevents title generation', async () => {
    jest.mocked(mmkv.getBoolean).mockImplementation((key) => key === AppSettings.AutoGenerateTitle)
    jest.mocked(Chats.actions.saveGeneratedReply).mockImplementationOnce(
        async (_chatId, id, text) => {
            const queue = useGenerationQueue.getState()
            expect(queue.generations[1].stage).toBe('saving')
            queue.cancel(1)
            expect(queue.generations[1].controller.signal.aborted).toBe(true)
            const swipe = messages.find((item) => item.id === id)!.swipes[0]
            swipe.swipe = text
            return swipe
        }
    )
    await expect(run()).rejects.toThrow()
    expect(messages[7].swipes[0].swipe).toBe('Short output')
    expect(Chats.actions.saveGeneratedReply).toHaveBeenCalledTimes(1)
    expect(buildRequest).toHaveBeenCalledTimes(1)
    expect(Chats.db.update.chat).not.toHaveBeenCalled()
    expect(useChatAccessState.getState().leases).toEqual({})
})

test('an abort while the completed parser flushes does not discard its output', async () => {
    mockRespond = async (params, finish) => {
        params.onData({ type: 'text', content: 'Completed reply<thi' })
        finish('completed')
    }
    const unsubscribe = useGenerationQueue.subscribe((state) => {
        if (state.generations[1]?.text === 'Completed reply<thi')
            useGenerationQueue.getState().cancel(1)
    })
    try {
        await run()
        expect(messages[7].swipes[0].swipe).toBe('Completed reply<thi')
        expect(Chats.actions.saveGeneratedReply).toHaveBeenCalledTimes(1)
    } finally {
        unsubscribe()
    }
})

test('a save error cannot invoke cancellation saving even if the signal is aborted', async () => {
    jest.mocked(Chats.actions.saveGeneratedReply).mockImplementationOnce(async () => {
        useGenerationQueue.getState().generations[1].controller.abort()
        throw new Error('Write failed')
    })
    await expect(run()).rejects.toThrow('Write failed')
    expect(Chats.actions.saveGeneratedReply).toHaveBeenCalledTimes(1)
    expect(useChatAccessState.getState().leases).toEqual({})
})

test('Stop during automatic summary saving preserves the summary and prevents the reply', async () => {
    settings.autoGenerate = true
    settings.autoThreshold = 1
    settings.autoMinHistory = 1
    settings.autoMaxCoverage = 100
    jest.mocked(Tokenizer.useTokenizerState.getState).mockReturnValue({
        getTokenCount: async (text: string) => {
            if (text === 'Short output') {
                const queue = useGenerationQueue.getState()
                expect(queue.generations[1].stage).toBe('saving')
                queue.cancel(1)
                queue.cancelSummary(1)
                expect(queue.generations[1].controller.signal.aborted).toBe(true)
                expect(queue.generations[1].summaryController?.signal.aborted).toBe(true)
            }
            return Math.ceil(text.length / 4)
        },
    } as never)
    await expect(run()).rejects.toThrow()
    expect(getSummary(1)).toMatchObject({ status: 'accepted', content: 'Short output' })
    expect(buildRequest).toHaveBeenCalledTimes(1)
    expect(Chats.actions.saveGeneratedReply).not.toHaveBeenCalled()
    expect(useChatAccessState.getState().leases).toEqual({})
})

test('concurrent mode has no numeric cap and still admits only one operation per chat', () => {
    jest.mocked(mmkv.getBoolean).mockReturnValue(true)
    const queue = useGenerationQueue.getState()
    const operations = Array.from({ length: 10 }, (_, index) => queue.reserve(index + 1)!)
    expect(operations.every(Boolean)).toBe(true)
    expect(queue.reserve(1)).toBeUndefined()
    queue.cancel(1)
    expect(queue.reserve(1)).toBeUndefined()
    queue.finish(operations[0])
    expect(queue.reserve(1)).toBeDefined()
    operations.slice(1).forEach(queue.finish)
})

test('disabled concurrent mode retains its slot until cancellation settles', () => {
    const queue = useGenerationQueue.getState()
    const operation = queue.reserve(1)!
    queue.cancel(1)
    expect(queue.reserve(2)).toBeUndefined()
    queue.finish(operation)
    expect(queue.reserve(2)).toBeDefined()
})

test('replacement gaps remain ordered and covered message bodies are never fetched', async () => {
    mockSummaries.push(summary(1, 1, 2, 'First memory'), summary(2, 4, 4, 'Second memory'))
    await run()
    const prompt = payload()
    expect(prompt.indexOf('First memory')).toBeLessThan(prompt.indexOf('New user facts'))
    expect(prompt.indexOf('New user facts')).toBeLessThan(prompt.indexOf('Second memory'))
    const ids = jest
        .mocked(Chats.db.live.historyPage)
        .mock.calls.flatMap(([, options]) => options.entryIds ?? [])
    expect(ids).not.toEqual(expect.arrayContaining([1, 2, 4]))
    expect(ids).not.toContain(1)
    expect(ids).not.toContain(2)
    expect(ids).not.toContain(4)
})

test('draft coverage is restricted to actual included messages', () => {
    const prepared = prepareSummary(1, 4)
    const included: ContextItem[] = [
        { id: 3, role: 'user', content: 'New', tokens: 10 },
        { id: 4, role: 'assistant', content: 'Answer', tokens: 10 },
    ]
    startSummaryDraft(prepared, included)
    expect(createSummaryDraft).toHaveBeenCalledWith(1, messages.slice(2, 4), undefined)
})

test('cancelling only the automatic summary keeps its draft and proceeds with full history', async () => {
    settings.autoGenerate = true
    settings.autoThreshold = 1
    settings.autoMinHistory = 1
    settings.autoMaxCoverage = 100
    let index = 0
    mockRespond = async (params, finish) => {
        if (index++ === 0) {
            params.onData({ type: 'text', content: 'Unfinished memory' })
            useGenerationQueue.getState().cancelSummary(1)
            finish('cancelled')
        } else {
            params.onData({ type: 'text', content: 'The reply' })
            finish('completed')
        }
    }
    await run()
    expect(buildRequest).toHaveBeenCalledTimes(2)
    expect(getSummary(1)).toMatchObject({
        status: 'draft',
        content: 'Unfinished memory',
        error: { reason: 'cancelled' },
    })
    expect(payload(1)).toContain('Earlier user facts')
    expect(payload(1)).not.toContain('Unfinished memory')
    expect(Chats.actions.saveGeneratedReply).toHaveBeenCalledWith(
        1,
        8,
        'The reply',
        expect.anything()
    )
})

test('cancelling a standalone summary keeps its draft without reporting a failed request', async () => {
    mockRespond = async (params, finish) => {
        params.onData({ type: 'text', content: 'Unfinished memory' })
        useGenerationQueue.getState().cancelSummary(1)
        finish('cancelled')
    }
    await expect(runSummary()).resolves.toBeUndefined()
    expect(getSummary(1)).toMatchObject({
        status: 'draft',
        content: 'Unfinished memory',
        error: { reason: 'cancelled' },
    })
    expect(useChatAccessState.getState().leases).toEqual({})
    expect(useGenerationQueue.getState().generations).toEqual({})
})

test('summary edits respect the chat lock and deleting waits until the next reply to generate a replacement', async () => {
    settings.autoGenerate = true
    settings.autoThreshold = 1
    settings.autoMinHistory = 1
    settings.autoMaxCoverage = 100
    mockSummaries.push(summary(1, 1, 4, 'Existing memory'))
    const token = acquireChatLease(1)
    expect(() => deleteSummary(1)).toThrow('Chat is busy')
    expect(() => saveSummary(1, 'Edited memory')).toThrow('Chat is busy')
    releaseChatLease(1, token)
    deleteSummary(1)
    expect(getSummary(1)).toBeUndefined()
    expect(buildRequest).not.toHaveBeenCalled()
    expect(useGenerationQueue.getState().generations).toEqual({})
    await run()
    expect(buildRequest).toHaveBeenCalledTimes(2)
    expect(getSummary(1)?.status).toBe('accepted')
})

test('an output-limited summary remains an actionable draft without changing reply settings', async () => {
    mockRespond = async (params, finish) => {
        params.onData({ type: 'text', content: 'Incomplete memory' })
        params.onFinishReason?.('length')
        finish('completed')
    }
    await expect(runSummary()).rejects.toThrow('Output limit reached')
    expect(getSummary(1)).toMatchObject({
        status: 'draft',
        content: 'Incomplete memory',
        error: { reason: 'output_limit' },
    })
    expect(Chats.actions.saveGeneratedReply).not.toHaveBeenCalled()
    expect(useChatAccessState.getState().leases).toEqual({})
})

test('consolidation shares context construction and replaces only its selected summaries', async () => {
    mockSummaries.push(
        summary(1, 1, 2, 'Memory A with quite a lot of details. '.repeat(3)),
        summary(2, 3, 4, 'Memory B with quite a lot of details. '.repeat(3))
    )
    await runConsolidation([1, 2])
    const prompt = jest.mocked(buildRequest).mock.calls[0][0].prompt as {
        role: string
        content: string
    }[]
    expect(prompt[0].content).toBe(`${settings.consolidationPrompt}\nReply normally.`)
    expect(payload()).toContain('Memory A')
    expect(payload()).toContain('Memory B')
    expect(payload()).not.toContain('Earlier user facts')
    expect(getSummary(3)).toMatchObject({
        kind: 'consolidation',
        status: 'accepted',
        start_entry_id: 1,
        end_entry_id: 4,
    })
    expect(getSummary(1)?.status).toBe('replaced')
    expect(getSummary(2)?.status).toBe('replaced')
})

test('long conversations fetch only a context-sized page of message bodies', async () => {
    settings.enabled = false
    messages = Array.from({ length: 1000 }, (_, index) =>
        message(index + 1, index === 999 ? '' : 'Long message content. '.repeat(5))
    )
    jest.mocked(getCurrentSampler).mockReturnValue({
        ...defaultSamplerConfig,
        max_length: 256,
        genamt: 64,
    })
    await run({ swipeId: 1000, start: { text: 0, reasoning: 0 } })
    const ids = jest
        .mocked(Chats.db.live.historyPage)
        .mock.calls.flatMap(([, options]) => options.entryIds ?? [])
    expect(ids.length).toBeLessThan(12)
    expect(Math.min(...ids)).toBeGreaterThan(980)
    expect(payload()).not.toContain('Long message content. '.repeat(100))
})

test('a title failure cannot discard or resave an already committed reply', async () => {
    jest.mocked(mmkv.getBoolean).mockImplementation((key) => key === AppSettings.AutoGenerateTitle)
    let index = 0
    mockRespond = async (params, finish) => {
        if (index++ === 0) {
            params.onData({ type: 'text', content: 'Saved reply' })
            finish('completed')
        } else finish('failed')
    }
    await expect(run()).rejects.toThrow('Generation failed')
    expect(messages[7].swipes[0].swipe).toBe('Saved reply')
    expect(Chats.actions.saveGeneratedReply).toHaveBeenCalledTimes(1)
    expect(useChatAccessState.getState().leases).toEqual({})
})

test('title flow can run independently without a completion or summary request', async () => {
    messages[7].swipes[0].swipe = 'Already committed reply'
    await runOperation(async (operation) => generateTitle(operation, await obtainFields(1)))
    expect(buildRequest).toHaveBeenCalledTimes(1)
    expect(payload()).toContain('Already committed reply')
    expect(Chats.db.update.chat).toHaveBeenCalledWith(
        1,
        { name: 'Short Output' },
        expect.anything()
    )
    expect(Chats.actions.saveGeneratedReply).not.toHaveBeenCalled()
    expect(createSummaryDraft).not.toHaveBeenCalled()
})

test('automatic consolidation uses summary inputs without inheriting completion loaders', async () => {
    settings.autoGenerate = true
    settings.consolidateSummaries = true
    settings.consolidationThreshold = 10
    settings.autoThreshold = 1
    settings.autoMinHistory = 1
    settings.autoMaxCoverage = 0
    mockSummaries.push(
        summary(1, 1, 2, 'Memory A with many details. '.repeat(8)),
        summary(2, 3, 4, 'Memory B with many details. '.repeat(8))
    )
    await run()
    expect(buildRequest).toHaveBeenCalledTimes(2)
    expect(payload()).toContain('Memory A')
    expect(payload()).toContain('Memory B')
    expect(payload()).not.toContain('Recent user message')
    expect(payload(1)).toContain('Short output')
    expect(payload(1)).not.toContain('Memory A')
    expect(getSummary(3)).toMatchObject({ kind: 'consolidation', status: 'accepted' })
})

test('summary flow omits ordinary sources inherited from a completion', async () => {
    const retrieve = jest.fn(async () => [])
    await runOperation(async (operation) => {
        const fields = await obtainFields(1)
        fields.dataSources.push({ name: 'author_notes', tokenBudget: 20, priority: 1, retrieve })
        await generateSummary(operation, fields)
    })
    expect(retrieve).not.toHaveBeenCalled()
    expect(getDataSources).not.toHaveBeenCalled()
    expect(getSummary(1)?.status).toBe('accepted')
})

test('live speech receives only streamed answer text and finishes independently of title generation', async () => {
    jest.mocked(useTTSSettingsStore.getState).mockReturnValue({
        enabled: true,
        liveTTS: true,
    } as never)
    jest.mocked(startTTSSession).mockReturnValueOnce(17)
    mockRespond = async (params, finish) => {
        params.onData({ type: 'text', content: '<think>Private</think>Spoken answer' })
        finish('completed')
    }
    await run()
    expect(startTTSSession).toHaveBeenCalledWith(
        expect.objectContaining({ kind: 'live', chatId: 1, swipeId: 8 }),
        { automatic: true, initialText: '' }
    )
    expect(appendTTSText).toHaveBeenCalledWith(17, 'Spoken answer')
    expect(appendTTSText).not.toHaveBeenCalledWith(17, 'Private')
    expect(finishTTSSource).toHaveBeenCalledWith(17)
})

test('automatic completion speech skips a chat that was left during generation', async () => {
    jest.mocked(useTTSSettingsStore.getState).mockReturnValue({
        enabled: true,
        liveTTS: false,
        auto: true,
    } as never)
    mockRespond = async (params, finish) => {
        params.onData({ type: 'text', content: 'Saved answer' })
        mockChatId = 2
        finish('completed')
    }
    await run()
    expect(startTTSSession).not.toHaveBeenCalled()
    expect(Chats.actions.saveGeneratedReply).toHaveBeenCalledTimes(1)
})
