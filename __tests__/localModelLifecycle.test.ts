import { initLlama } from 'cui-llama.rn'

import { useLocalModelResourceState } from '../lib/engine/local/operations'
import { localRuntime, useLocalRuntime } from '../lib/engine/local/runtime'
import { db as modelDb } from '../lib/state/models/db'
let mockGenerations: Record<number, { mode: string; chatId: number }> = {}
jest.mock('../lib/engine/generation/store', () => ({
    useGenerationQueue: { getState: () => ({ generations: mockGenerations }) },
}))

jest.mock('cui-llama.rn', () => ({ initLlama: jest.fn() }))
jest.mock('@vali98/react-native-fs', () => ({ closeFd: jest.fn(), getContentFd: jest.fn() }))
jest.mock('i18next', () => ({ t: (key: string) => key }))
jest.mock('../lib/state/models/ggml', () => ({ checkGGMLDeprecated: () => false }))
jest.mock('../lib/state/models/db', () => ({
    db: { query: { model: jest.fn() }, update: { loaded: jest.fn() } },
}))
jest.mock('../lib/state/models/actions', () => ({}))
jest.mock('../lib/state/logger', () => ({
    Logger: { info: jest.fn(), error: jest.fn(), warnToast: jest.fn(), errorToast: jest.fn() },
}))
jest.mock('../lib/storage/mmkv', () => ({
    mmkv: { getBoolean: jest.fn() },
    createMMKVStorage: () => ({ getItem: () => null, setItem: jest.fn(), removeItem: jest.fn() }),
}))
jest.mock('../lib/utils/file', () => ({ FileOperations: { fileExists: () => true } }))
const config = {
    context_length: 4096,
    threads: 4,
    gpu_layers: 0,
    batch: 512,
    ctx_shift: true,
    devices: [],
}
const tick = async () => {
    for (let i = 0; i < 30; i++) await Promise.resolve()
}
const model = (id: number) =>
    ({ id, name: `Model ${id}`, file_path: `/models/${id}.gguf`, quantization: '1' }) as any
const context = (events: string[]) => ({
    release: jest.fn(async () => {
        events.push('release model')
    }),
    releaseMultimodal: jest.fn(async () => {
        events.push('release projector')
    }),
    initMultimodal: jest.fn(async () => {
        events.push('load projector')
    }),
    isMultimodalEnabled: jest.fn(async () => true),
    getMultimodalSupport: jest.fn(async () => ({ vision: true, audio: false })),
})
beforeEach(() => {
    jest.clearAllMocks()
    mockGenerations = {}
    useLocalRuntime.setState({ session: undefined })
})

test('a model switch unloads the previous model and loads its linked projector inside one queue entry', async () => {
    const events: string[] = []
    const previous = context(events)
    const next = context(events)
    useLocalRuntime.setState({
        session: { model: model(1), context: previous as any, projector: model(3), config },
    })
    jest.mocked(initLlama).mockImplementationOnce(async () => {
        events.push('load model')
        return next as any
    })
    jest.mocked(modelDb.query.model).mockResolvedValue(model(4))
    await localRuntime.load({ ...model(2), mmprojLink: { mmproj_id: 4 } }, config)
    expect(events).toEqual(['release projector', 'release model', 'load model', 'load projector'])
    expect(useLocalRuntime.getState().session?.model?.id).toBe(2)
    expect(useLocalRuntime.getState().session?.projector?.id).toBe(4)
    expect(useLocalModelResourceState.getState().operations).toBe(0)
})

test('a queued model load waits for native unloading to finish', async () => {
    const events: string[] = []
    const previous = context(events)
    let release!: () => void
    previous.release.mockImplementationOnce(
        () =>
            new Promise<void>((resolve) => {
                release = resolve
            })
    )
    useLocalRuntime.setState({ session: { model: model(1), context: previous as any, config } })
    jest.mocked(initLlama).mockResolvedValueOnce(context(events) as any)
    const unload = localRuntime.unload()
    const load = localRuntime.load(model(2), config)
    await tick()
    expect(initLlama).not.toHaveBeenCalled()
    expect(useLocalModelResourceState.getState().operations).toBe(2)
    release()
    await Promise.all([unload, load])
    expect(initLlama).toHaveBeenCalledTimes(1)
    expect(useLocalRuntime.getState().session?.model?.id).toBe(2)
    expect(useLocalModelResourceState.getState().operations).toBe(0)
})

test('model unloading is blocked until a deferred local summary has settled', async () => {
    const previous = context([])
    useLocalRuntime.setState({ session: { model: model(1), context: previous as any, config } })
    mockGenerations = { 1: { mode: 'local', chatId: 1 } }
    await expect(localRuntime.unload()).rejects.toThrow()
    expect(previous.release).not.toHaveBeenCalled()
    mockGenerations = {}
    await localRuntime.unload()
    expect(previous.release).toHaveBeenCalledTimes(1)
})

test('native load progress is exposed until the model is ready', async () => {
    let ready!: () => void
    jest.mocked(initLlama).mockImplementationOnce((_params, onProgress) => {
        onProgress?.(35)
        return new Promise((resolve) => {
            ready = () => resolve(context([]) as any)
        })
    })
    const loading = localRuntime.load(model(2), config)
    await tick()
    expect(useLocalModelResourceState.getState().activity).toEqual({
        kind: 'loading',
        name: 'Model 2',
        progress: 35,
    })
    expect(useLocalModelResourceState.getState().operations).toBe(1)
    ready()
    await loading
    expect(useLocalModelResourceState.getState().activity).toBeUndefined()
    expect(useLocalRuntime.getState().session?.model?.id).toBe(2)
})

test('failed native loading leaves a dismissible error and releases local capacity', async () => {
    jest.mocked(initLlama).mockRejectedValueOnce(new Error('out of memory'))
    await expect(localRuntime.load(model(2), config)).rejects.toThrow('out of memory')
    expect(useLocalModelResourceState.getState()).toMatchObject({
        operations: 0,
        activity: { kind: 'loading', error: 'out of memory' },
    })
    expect(useLocalRuntime.getState().session?.model).toBeUndefined()
    useLocalModelResourceState.getState().dismissNotice()
    expect(useLocalModelResourceState.getState().activity).toBeUndefined()
    jest.mocked(initLlama).mockResolvedValueOnce(context([]) as any)
    await localRuntime.load(model(2), config)
    expect(useLocalRuntime.getState().session?.model?.id).toBe(2)
})

test('a failed projector load is reported without marking the projector loaded', async () => {
    const nativeContext = context([])
    nativeContext.initMultimodal.mockRejectedValueOnce(new Error('unsupported projector'))
    jest.mocked(initLlama).mockResolvedValueOnce(nativeContext as any)
    jest.mocked(modelDb.query.model).mockResolvedValueOnce(model(3))
    await expect(
        localRuntime.load({ ...model(2), mmprojLink: { mmproj_id: 3 } }, config)
    ).rejects.toThrow('unsupported projector')
    expect(useLocalRuntime.getState().session).toBeUndefined()
    expect(nativeContext.release).toHaveBeenCalledTimes(1)
    expect(useLocalRuntime.getState().session?.projector).toBeUndefined()
    expect(useLocalModelResourceState.getState()).toMatchObject({
        operations: 0,
        activity: { kind: 'projector', error: 'unsupported projector' },
    })
})
