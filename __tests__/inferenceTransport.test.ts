import { fetch as streamFetch } from 'expo/fetch'
import { TextEncoder, TextDecoder } from 'util'

import { APIRequestParams, executeRequest } from '../lib/engine/api/builder'
import { defaultTemplates } from '../lib/engine/api/prebuiltTemplates'
import { buildRequest } from '../lib/engine/api/requestBuilder'
import { Logger } from '../lib/state/logger'

jest.mock('expo/fetch', () => ({ fetch: jest.fn() }))
jest.mock('expo-application', () => ({ nativeApplicationVersion: 'test' }))
jest.mock('i18next', () => ({ t: (key: string) => key }))
jest.mock('../lib/engine/api/requestBuilder', () => ({ buildRequest: jest.fn() }))
jest.mock('../lib/state/logger', () => ({ Logger: { errorToast: jest.fn(), error: jest.fn() } }))
jest.mock('../lib/storage/mmkv', () => ({ mmkv: { getBoolean: () => false } }))
Object.assign(global, { TextEncoder, TextDecoder })

const parameters = () =>
    ({
        apiConfig: JSON.parse(JSON.stringify(defaultTemplates[0])),
        apiValues: { ...defaultTemplates[0].defaultValues, configName: 'OpenAI' },
        signal: new AbortController().signal,
        stopSequence: [],
        onData: jest.fn(),
        prompt: 'prompt',
        onComplete: jest.fn(),
        onCancel: jest.fn(),
    }) as unknown as APIRequestParams & {
        onData: jest.Mock
        onComplete: jest.Mock
        onCancel: jest.Mock
    }

const respond = (records: unknown[], status = 200) => {
    const bytes = new TextEncoder().encode(
        records.map((record) => `data: ${JSON.stringify(record)}\n\n`).join('')
    )
    let sent = false
    jest.mocked(streamFetch).mockResolvedValue({
        ok: status === 200,
        status,
        text: async () => 'failed',
        body: {
            getReader: () => ({
                read: async () =>
                    sent ? { done: true } : ((sent = true), { value: bytes, done: false }),
                cancel: async () => {},
            }),
        },
    } as unknown as Awaited<ReturnType<typeof streamFetch>>)
}

beforeEach(() => {
    jest.resetAllMocks()
    jest.mocked(buildRequest).mockResolvedValue({ model: 'test' })
})

afterEach(() => jest.useRealTimers())

test('a record can emit reasoning and text, in reasoning-first order', async () => {
    const params = parameters()
    params.apiConfig.request.reasoningParsePattern = 'choices.0.delta.reasoning'
    respond([{ choices: [{ delta: { content: 'answer', reasoning: 'thought' } }] }])
    await executeRequest(params)
    expect(params.onData.mock.calls.map(([event]) => event)).toEqual([
        { type: 'reasoning', content: 'thought' },
        { type: 'text', content: 'answer' },
    ])
    expect(params.onComplete).toHaveBeenCalledTimes(1)
    expect(params.onCancel).not.toHaveBeenCalled()
})

test('stop strings spanning deltas are removed without dropping ordinary suffixes', async () => {
    const params = parameters()
    params.stopSequence = ['.END']
    respond(['hello .EN', 'D world .E'].map((content) => ({ choices: [{ delta: { content } }] })))
    await executeRequest(params)
    expect(params.onData.mock.calls.map(([event]) => event.content).join('')).toBe(
        'hello  world .E'
    )
})

test.each(['http', 'provider', 'network'])(
    '%s errors finalize once and do not invoke successful completion',
    async (kind) => {
        const params = parameters()
        respond(
            kind === 'provider' ? [{ error: { message: 'bad request' } }] : [],
            kind === 'http' ? 500 : 200
        )
        if (kind === 'network') jest.mocked(streamFetch).mockRejectedValue(new Error('offline'))
        await expect(executeRequest(params)).rejects.toThrow()
        expect(params.onComplete).not.toHaveBeenCalled()
        expect(params.onCancel).not.toHaveBeenCalled()
    }
)

test('completion waits for its save callback', async () => {
    const params = parameters()
    let finishSave!: () => void
    let entered!: () => void
    const saving = new Promise<void>((resolve) => {
        entered = resolve
    })
    params.onComplete.mockImplementation(() => {
        entered()
        return new Promise<void>((resolve) => {
            finishSave = resolve
        })
    })
    respond([])
    let settled = false
    const pending = executeRequest(params).then(() => {
        settled = true
    })
    await saving
    expect(settled).toBe(false)
    finishSave()
    await pending
    expect(settled).toBe(true)
    expect(params.onComplete).toHaveBeenCalledTimes(1)
})

test.each([true, false])(
    'request failures respect showErrorToast=%s without hiding failure',
    async (showErrorToast) => {
        const params = parameters()
        respond([], 500)
        await expect(executeRequest({ ...params, showErrorToast })).rejects.toThrow()
        expect(params.onComplete).not.toHaveBeenCalled()
        if (showErrorToast) expect(Logger.errorToast).toHaveBeenCalled()
        else {
            expect(Logger.errorToast).not.toHaveBeenCalled()
            expect(Logger.error).toHaveBeenCalled()
        }
    }
)

test('cancellation while preparing the payload prevents a network request', async () => {
    const params = parameters()
    const controller = new AbortController()
    params.signal = controller.signal
    let finish!: (payload: { model: string }) => void
    jest.mocked(buildRequest).mockReturnValueOnce(
        new Promise((resolve) => {
            finish = resolve
        })
    )
    const pending = executeRequest(params)
    const rejected = expect(pending).rejects.toThrow()
    controller.abort()
    finish({ model: 'test' })
    await rejected
    expect(streamFetch).not.toHaveBeenCalled()
    expect(params.onCancel).toHaveBeenCalledTimes(1)
    expect(params.onComplete).not.toHaveBeenCalled()
})

test('Horde failures settle their task and finalize once', async () => {
    const params = parameters()
    params.apiConfig.request.requestType = 'horde'
    const nativeFetch = jest.spyOn(global, 'fetch').mockRejectedValueOnce(new Error('offline'))
    try {
        await expect(executeRequest(params)).rejects.toThrow()
        expect(params.onComplete).not.toHaveBeenCalled()
        expect(params.onCancel).not.toHaveBeenCalled()
    } finally {
        nativeFetch.mockRestore()
    }
})

test('Horde success emits its result and invokes the completion follow-up', async () => {
    jest.useFakeTimers()
    const params = parameters()
    params.apiConfig.request.requestType = 'horde'
    params.apiConfig.request.responseParsePattern = 'generations.0.text'
    const nativeFetch = jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce({ status: 202, json: async () => ({ id: 'job' }) } as Response)
        .mockResolvedValueOnce({
            ok: true,
            json: async () => ({ done: true, generations: [{ text: 'answer' }] }),
        } as Response)
    try {
        const pending = executeRequest(params)
        await jest.advanceTimersByTimeAsync(5000)
        await pending
        expect(params.onData).toHaveBeenCalledWith({ type: 'text', content: 'answer' })
        expect(params.onComplete).toHaveBeenCalledTimes(1)
    } finally {
        nativeFetch.mockRestore()
    }
})

test('aborting Horde wakes polling immediately and deletes the known remote job', async () => {
    jest.useFakeTimers()
    const params = parameters()
    const controller = new AbortController()
    params.signal = controller.signal
    params.apiConfig.request.requestType = 'horde'
    const nativeFetch = jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce({ status: 202, json: async () => ({ id: 'job' }) } as Response)
        .mockResolvedValue({ ok: true } as Response)
    try {
        const pending = executeRequest(params)
        const rejected = expect(pending).rejects.toThrow()
        await jest.advanceTimersByTimeAsync(0)
        controller.abort()
        await rejected
        expect(nativeFetch).toHaveBeenCalledWith(
            expect.stringContaining('/status/job'),
            expect.objectContaining({ method: 'DELETE' })
        )
        expect(params.onCancel).toHaveBeenCalledTimes(1)
        expect(params.onComplete).not.toHaveBeenCalled()
        expect(jest.getTimerCount()).toBe(0)
    } finally {
        nativeFetch.mockRestore()
    }
})

test('a save failure cannot invoke cancellation or save twice', async () => {
    const params = parameters()
    const controller = new AbortController()
    params.signal = controller.signal
    params.onComplete.mockImplementation(async () => {
        controller.abort()
        throw new Error('Save failed')
    })
    respond([])
    await expect(executeRequest(params)).rejects.toThrow('Save failed')
    expect(params.onComplete).toHaveBeenCalledTimes(1)
    expect(params.onCancel).not.toHaveBeenCalled()
})

test('an unusable payload fails before starting transport', async () => {
    const params = parameters()
    jest.mocked(buildRequest).mockResolvedValueOnce(undefined)
    await expect(executeRequest(params)).rejects.toThrow('Generation failed')
    expect(params.onComplete).not.toHaveBeenCalled()
    expect(streamFetch).not.toHaveBeenCalled()
})
