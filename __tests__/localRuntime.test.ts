import { initLlama } from 'cui-llama.rn'

import { localRuntime, useLocalRuntime, type LocalSession } from '../lib/engine/local/runtime'
import {
    restoreLocalSession,
    saveLocalSession,
    useLocalSessionState,
} from '../lib/engine/local/sessions'
import { refreshModelCapabilities, validateDraftPair } from '../lib/state/models/actions'
import { db as modelDb } from '../lib/state/models/db'

let mockFileExists = true
let mockGenerations: Record<number, { mode: string; chatId: number }> = {}
jest.mock('../lib/engine/generation/store', () => ({
    useGenerationQueue: { getState: () => ({ generations: mockGenerations }) },
}))
jest.mock('cui-llama.rn', () => ({
    initLlama: jest.fn(),
    RNLLAMA_MTMD_DEFAULT_MEDIA_MARKER: '<media>',
}))
jest.mock('@vali98/react-native-fs', () => ({ closeFd: jest.fn(), getContentFd: jest.fn() }))
jest.mock('../lib/storage/mmkv', () => ({
    createMMKVStorage: () => ({ getItem: jest.fn(), setItem: jest.fn(), removeItem: jest.fn() }),
}))
jest.mock('../lib/utils/file', () => ({
    FileOperations: {
        fileExists: () => mockFileExists,
        deleteFile: jest.fn(),
        fileInfo: () => ({ size: 0 }),
    },
}))
jest.mock('../lib/constants/directories', () => ({
    AppDirectory: { SessionPath: 'file:///sessions/' },
}))
jest.mock('expo-file-system', () => ({
    Directory: class {
        create() {}
    },
}))
jest.mock('../lib/state/models/db', () => ({
    db: { query: { model: jest.fn() }, update: { loaded: jest.fn() } },
}))
jest.mock('../lib/state/models/actions', () => ({
    refreshModelCapabilities: jest.fn(),
    validateDraftPair: jest.fn(),
}))

const model = {
    id: 1,
    name: 'Model',
    file_path: 'file:///model.gguf',
    quantization: '2',
} as LocalSession['model']
const config = {
    context_length: 4096,
    threads: 4,
    gpu_layers: 0,
    batch: 512,
    ctx_shift: true,
    devices: [],
}
const context = () => ({
    release: jest.fn(async () => {}),
    tokenize: jest.fn(async () => ({ tokens: [1, 2] })),
    loadSession: jest.fn(async () => ({ tokens_loaded: 2, prompt: '' })),
    saveSession: jest.fn(async () => 2),
    completion: jest.fn(async () => ({ text: 'done', timings: {} })),
    stopCompletion: jest.fn(async () => {}),
})
const session = (native: ReturnType<typeof context>): LocalSession => ({
    model,
    config,
    context: native as unknown as LocalSession['context'],
})

beforeEach(() => {
    jest.clearAllMocks()
    mockFileExists = true
    mockGenerations = {}
    useLocalRuntime.setState({ session: undefined })
    useLocalSessionState.setState({ tokens: [], restoredContext: undefined })
})

test('failed native initialization rejects without publishing a loaded model or timestamp', async () => {
    jest.mocked(initLlama).mockRejectedValueOnce(new Error('allocation failed'))
    await expect(localRuntime.load(model, config)).rejects.toThrow('allocation failed')
    expect(useLocalRuntime.getState().session).toBeUndefined()
    expect(modelDb.update.loaded).not.toHaveBeenCalled()
})

test('a local generation owns the native model until its complete operation is released', async () => {
    const native = context()
    const loaded = session(native)
    useLocalRuntime.setState({ session: loaded })
    mockGenerations = { 7: { mode: 'local', chatId: 7 } }
    await expect(localRuntime.unload()).rejects.toThrow('in use by another task')
    await expect(
        localRuntime.complete(
            loaded,
            { prompt: 'hello' },
            {
                chatId: 8,
                signal: new AbortController().signal,
                onToken: jest.fn(),
            }
        )
    ).rejects.toThrow('in use by another task')
    await localRuntime.complete(
        loaded,
        { prompt: 'hello' },
        {
            chatId: 7,
            signal: new AbortController().signal,
            onToken: jest.fn(),
        }
    )
    expect(native.completion).toHaveBeenCalledTimes(1)
    expect(native.release).not.toHaveBeenCalled()
})

test.each(['sync', 'async'])(
    'completion cancellation handles a %s native stop and suppresses late tokens',
    async (kind) => {
        const native = context()
        if (kind === 'sync') native.stopCompletion.mockReturnValueOnce(undefined as never)
        const loaded = session(native)
        useLocalRuntime.setState({ session: loaded })
        const controller = new AbortController()
        const onToken = jest.fn()
        native.completion.mockImplementationOnce(async (...args: unknown[]) => {
            controller.abort()
            const receive = args[1] as (data: { token: string }) => void
            receive({ token: 'late output' })
            return { text: '', timings: {} }
        })
        await localRuntime.complete(loaded, { prompt: 'hello' } as never, {
            signal: controller.signal,
            onToken,
        })
        expect(native.stopCompletion).toHaveBeenCalledTimes(1)
        expect(onToken).not.toHaveBeenCalled()
    }
)

test('disabling mismatch warnings skips JS token comparison but still uses native restoration', async () => {
    const native = context()
    const confirmMismatch = jest.fn(async () => true)
    await restoreLocalSession(session(native), 'prompt', [], {
        signal: new AbortController().signal,
        warnOnMismatch: false,
        confirmMismatch,
    })
    expect(native.tokenize).not.toHaveBeenCalled()
    expect(confirmMismatch).not.toHaveBeenCalled()
    expect(native.loadSession).toHaveBeenCalledWith('/sessions/llama-session.bin')
})

test('declining a mismatch does not load the checkpoint', async () => {
    const native = context()
    useLocalSessionState.setState({ tokens: [9, 9] })
    const proceed = await restoreLocalSession(session(native), 'prompt', [], {
        signal: new AbortController().signal,
        warnOnMismatch: true,
        confirmMismatch: async () => false,
    })
    expect(proceed).toBe(false)
    expect(native.loadSession).not.toHaveBeenCalled()
})

test('failed session saving leaves the last successful token metadata intact', async () => {
    const native = context()
    useLocalSessionState.setState({ tokens: [9, 9] })
    native.saveSession.mockRejectedValueOnce(new Error('disk full'))
    await expect(saveLocalSession(session(native), 'prompt', [])).rejects.toThrow('disk full')
    expect(useLocalSessionState.getState().tokens).toEqual([9, 9])
})

test('embedded MTP is configured at initialization and carried to text completions', async () => {
    const native = context()
    jest.mocked(initLlama).mockResolvedValueOnce(native as any)
    const loaded = await localRuntime.load(
        { ...model, model_type: 'main_with_nextn', speculation_enabled: true, draft_tokens: 3 },
        config
    )
    expect(initLlama).toHaveBeenLastCalledWith(
        expect.objectContaining({ speculative: { type: 'draft-mtp', n_max: 3 } }),
        expect.any(Function)
    )
    await localRuntime.complete(loaded, { prompt: 'text' } as never, {
        signal: new AbortController().signal,
        onToken: jest.fn(),
    })
    expect(native.completion).toHaveBeenLastCalledWith(
        expect.objectContaining({ speculative: { type: 'draft-mtp', n_max: 3 } }),
        expect.any(Function)
    )
})

test.each(['main', 'mtp_head'] as const)(
    'a linked %s selects its native decoding implementation',
    async (modelType) => {
        const draft = {
            ...model,
            id: 2,
            file_path: 'file:///draft.gguf',
            model_type: modelType,
        } as LocalSession['model']
        jest.mocked(refreshModelCapabilities).mockResolvedValueOnce(draft)
        jest.mocked(initLlama).mockResolvedValueOnce(context() as any)
        const loaded = await localRuntime.load(
            {
                ...model,
                model_type: 'main',
                speculation_enabled: true,
                draft_tokens: 4,
                draftLink: { model_id: 1, draft_id: 2 },
            },
            config
        )
        expect(validateDraftPair).toHaveBeenCalledWith(expect.objectContaining({ id: 1 }), draft)
        expect(initLlama).toHaveBeenLastCalledWith(
            expect.objectContaining({
                speculative: {
                    type: modelType === 'mtp_head' ? 'draft-mtp' : 'draft-simple',
                    n_max: 4,
                    draft: { model: 'file:///draft.gguf' },
                },
            }),
            expect.any(Function)
        )
        expect(loaded.draft?.id).toBe(2)
    }
)

test('media requests disable speculation without removing the model configuration', async () => {
    const native = context()
    const loaded = { ...session(native), speculation: { type: 'draft-mtp' as const, n_max: 3 } }
    useLocalRuntime.setState({ session: loaded })
    await localRuntime.complete(loaded, { prompt: 'image', media_paths: ['image.png'] } as never, {
        signal: new AbortController().signal,
        onToken: jest.fn(),
    })
    expect(native.completion).toHaveBeenLastCalledWith(
        expect.objectContaining({ speculative: false }),
        expect.any(Function)
    )
    expect(loaded.speculation.type).toBe('draft-mtp')
})
