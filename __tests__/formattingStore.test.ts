import { Instructs } from '../lib/state/Instructs'
import { Logger } from '../lib/state/Logger'

let mockRows: Record<string, unknown>[] = []
let mockReadError: Error | undefined
const mockWrite = jest.fn()
jest.mock('../lib/state/Logger', () => ({ Logger: { info: jest.fn(), error: jest.fn() } }))
jest.mock('../db/db', () => ({
    db: {
        select: () => ({
            from: () => ({
                all: () => {
                    if (mockReadError) throw mockReadError
                    return mockRows
                },
            }),
        }),
    },
}))
jest.mock('../lib/storage/MMKV', () => ({
    createMMKVStorage: () => ({
        getItem: () => null,
        setItem: (...args: unknown[]) => mockWrite(...args),
        removeItem: jest.fn(),
    }),
}))
jest.mock('../lib/state/characters/links', () => ({
    CharacterLinks: { db: { delete: { linksByTarget: jest.fn(async () => {}) } } },
}))
const legacy = (id: number) => {
    const { prompt_format, stop_sequence: _stops, ...fields } = Instructs.defaultInstruct
    return {
        ...fields,
        id,
        name: `Preset ${id}`,
        system_prompt_format: prompt_format,
        stop_sequence: 'END, User:',
        macro: true,
        use_common_stop: true,
        activation_regex: 'old',
    }
}
beforeEach(() => {
    mockWrite.mockReset()
    mockReadError = undefined
    mockRows = [legacy(4), legacy(19)]
    Instructs.useInstruct.setState({
        presets: [],
        activePresetId: null,
        nextPresetId: 1,
        initialized: false,
        data: undefined,
        legacyActive: undefined,
    })
})

test('migration preserves IDs, active edits and whitespace, and removes retired fields', () => {
    Instructs.useInstruct.setState({
        activePresetId: 19,
        legacyActive: { ...legacy(19), system_prompt: 'Unsaved edit' } as never,
    })
    Instructs.initialize()
    const state = Instructs.useInstruct.getState()
    expect(state.presets.map((preset) => preset.id)).toEqual([4, 19])
    expect(state.nextPresetId).toBe(20)
    expect(state.data).toBe(state.presets[1])
    expect(state.data).toMatchObject({
        system_prompt: 'Unsaved edit',
        stop_sequence: ['END', ' User:'],
        prompt_format: Instructs.defaultInstruct.prompt_format,
    })
    expect(state.data).not.toHaveProperty('system_prompt_format')
    expect(state.data).not.toHaveProperty('use_common_stop')
    expect(state.data).not.toHaveProperty('activation_regex')
    const saved = mockWrite.mock.calls.at(-1)![1]
    expect(saved.version).toBe(8)
    expect(saved.state.initialized).toBe(true)
    expect(saved.state).not.toHaveProperty('data')
    expect(mockRows[1].system_prompt).not.toBe('Unsaved edit')
})

test('edits survive immediate preset switches and future creation never reuses deleted IDs', async () => {
    Instructs.initialize()
    const store = Instructs.useInstruct
    store.getState().setData({
        ...store.getState().data!,
        system_prompt: 'New prompt',
        stop_sequence: ['a,b', '\nUser:'],
    })
    store.getState().load(19)
    store.getState().load(4)
    expect(store.getState().data).toMatchObject({
        system_prompt: 'New prompt',
        stop_sequence: ['a,b', '\nUser:'],
    })
    await store.getState().remove(19)
    expect(store.getState().add({ ...Instructs.defaultInstruct, name: 'New preset' })).toBe(20)
    Instructs.initialize()
    expect(store.getState().presets.map((preset) => preset.id)).toEqual([4, 20])
})

test('restoring an older backup migrates its active envelope and database collection', async () => {
    const options = Instructs.useInstruct.persist.getOptions()
    const migrated = await options.migrate!(
        { data: { ...legacy(4), system_prompt: 'Restored edit' } },
        7
    )
    Instructs.useInstruct.setState(options.merge!(migrated, Instructs.useInstruct.getState()))
    Instructs.initialize()
    expect(Instructs.useInstruct.getState().data?.system_prompt).toBe('Restored edit')
    const persisted = mockWrite.mock.calls.at(-1)![1].state
    const hydrated = options.merge!(persisted, Instructs.useInstruct.getState())
    expect(hydrated.data).toBe(
        hydrated.presets.find((preset) => preset.id === hydrated.activePresetId)
    )
})

test('fresh installations seed defaults once', () => {
    mockRows = []
    Instructs.initialize()
    const presets = Instructs.useInstruct.getState().presets
    expect(presets.length).toBeGreaterThan(0)
    Instructs.initialize()
    expect(Instructs.useInstruct.getState().presets).toBe(presets)
})

test('migration failures are logged and rethrown without marking conversion complete', () => {
    mockReadError = new Error('Read failed')
    expect(() => Instructs.initialize()).toThrow('Read failed')
    expect(Logger.error).toHaveBeenCalledWith('[FORMATTING] Preset migration failed')
    expect(Instructs.useInstruct.getState().initialized).toBe(false)
})
