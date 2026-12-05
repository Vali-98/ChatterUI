import { defaultSamplerConfig } from '../lib/constants/SamplerData'
import { formatLocalPayload, formatLocalContinuation } from '../lib/engine/Local/format'

const mockFormatted = jest.fn()
const mockDetokenize = jest.fn(async (..._args: unknown[]) => '<end>')
const session = {
    context: {
        model: { metadata: { 'tokenizer.ggml.eos_token_id': '2' } },
        isMultimodalEnabled: async () => false,
        getFormattedChat: (...args: unknown[]) => mockFormatted(...args),
        detokenize: (...args: unknown[]) => mockDetokenize(...args),
    },
} as unknown as import('../lib/engine/Local/runtime').LocalSession
jest.mock('../lib/state/Logger', () => ({
    Logger: { error: jest.fn(), errorToast: jest.fn(), warnToast: jest.fn() },
}))
beforeEach(() => {
    mockFormatted.mockReset()
    mockDetokenize.mockClear()
    mockFormatted.mockResolvedValue({
        type: 'jinja',
        prompt: 'template prompt',
        additional_stops: ['<model-end>'],
    })
})

const nativeInput = () => ({
    prompt: [{ role: 'assistant', content: 'reply' }],
    samplers: defaultSamplerConfig,
    threads: 2,
    stopSequence: ['CUSTOM'],
})

test('the new formatter accepts built context without entering the previous generation pipeline', async () => {
    expect(await formatLocalPayload(session, nativeInput())).toMatchObject({
        prompt: 'template prompt',
        n_threads: 2,
    })
    expect(await formatLocalPayload(session, nativeInput())).not.toHaveProperty('stop')
    expect(mockFormatted).toHaveBeenCalledWith(
        nativeInput().prompt,
        null,
        expect.objectContaining({ add_generation_prompt: true })
    )
    expect(
        await formatLocalPayload(session, { ...nativeInput(), prompt: 'custom template' })
    ).toMatchObject({ prompt: 'custom template', stop: ['CUSTOM'] })
})

test('local continuation removes model boundary suffixes and avoids appending a generation prompt', async () => {
    mockFormatted.mockResolvedValue({
        type: 'jinja',
        prompt: 'assistant: reply<end><model-end>',
        additional_stops: ['<model-end>'],
    })
    expect(await formatLocalContinuation(session, nativeInput())).toMatchObject({
        prompt: 'assistant: reply',
    })
    expect(mockFormatted).toHaveBeenCalledWith(
        expect.any(Array),
        null,
        expect.objectContaining({ add_generation_prompt: false })
    )
    expect(mockDetokenize).toHaveBeenCalledWith([2])
})

test('native template reasoning declarations and media paths are preserved', async () => {
    mockFormatted.mockResolvedValue({
        type: 'jinja',
        prompt: 'assistant <think>',
        media_paths: ['image.png'],
        thinking_forced_open: true,
        thinking_start_tag: '<think>',
        thinking_end_tag: '</think>',
    })
    expect(await formatLocalPayload(session, nativeInput())).toMatchObject({
        media_paths: ['image.png'],
        thinking_forced_open: true,
        thinking_end_tag: '</think>',
    })
    mockFormatted.mockResolvedValue({
        type: 'jinja',
        prompt: 'assistant',
        thinking_forced_open: false,
    })
    expect(await formatLocalPayload(session, nativeInput())).toMatchObject({
        thinking_forced_open: false,
    })
})
