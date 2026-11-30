import { defaultSamplerConfig } from '../lib/constants/SamplerData'
import { buildLocalPayload } from '../lib/engine/Local/payload'
import type { GenerationInputs } from '../lib/engine/generation/inputs'

const mockFormatted = jest.fn()
const mockDetokenize = jest.fn(async (..._args: unknown[]) => '<end>')
jest.mock('../lib/engine/Local/LlamaLocal', () => ({
    Llama: {
        useLlamaModelStore: {
            getState: () => ({
                context: {
                    model: { metadata: { 'tokenizer.ggml.eos_token_id': '2' } },
                    isMultimodalEnabled: async () => false,
                    getFormattedChat: (...args: unknown[]) => mockFormatted(...args),
                    detokenize: (...args: unknown[]) => mockDetokenize(...args),
                },
            }),
        },
    },
}))
jest.mock('../lib/engine/generation/inputs', () => ({ prepareGenerationContext: async () => ({}) }))
jest.mock('../lib/engine/API/ContextBuilder', () => ({
    buildChatCompletionContext: async () => [{ role: 'assistant', content: 'reply' }],
    buildTextCompletionContext: async () => 'raw prompt',
}))
jest.mock('../lib/state/Logger', () => ({
    Logger: { error: jest.fn(), errorToast: jest.fn(), warnToast: jest.fn() },
}))
const inputs = (useModelTemplate: boolean) =>
    ({
        useModelTemplate,
        samplers: defaultSamplerConfig,
        localConfig: { context_length: 4096, threads: 2 },
        stopSequence: ['CUSTOM'],
    }) as GenerationInputs
beforeEach(() => {
    mockFormatted.mockReset()
    mockDetokenize.mockClear()
    mockFormatted.mockResolvedValue({
        type: 'jinja',
        prompt: 'template prompt',
        additional_stops: ['<model-end>'],
    })
})

test('embedded templates omit app stop strings; raw local prompts retain explicit stops', async () => {
    expect(await buildLocalPayload(inputs(true))).not.toHaveProperty('stop')
    expect(await buildLocalPayload(inputs(false))).toMatchObject({
        prompt: 'raw prompt',
        stop: ['CUSTOM'],
    })
})

test('continuation removes model-declared boundaries without a common stop list', async () => {
    mockFormatted.mockResolvedValue({
        type: 'jinja',
        prompt: 'assistant: reply<end><model-end>',
        additional_stops: ['<model-end>'],
    })
    expect(await buildLocalPayload(inputs(true), { continuing: true })).toMatchObject({
        prompt: 'assistant: reply',
    })
    expect(mockDetokenize).toHaveBeenCalledWith([2])
    expect(mockFormatted).toHaveBeenCalledWith(
        expect.any(Array),
        null,
        expect.objectContaining({ add_generation_prompt: false })
    )
})
