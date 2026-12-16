import { useConnectionStore } from '../lib/engine/api/connectionStore'
import { defaultTemplates } from '../lib/engine/api/prebuiltTemplates'
import { useGuideState } from '../lib/guides/state'
import { OnboardingStep, prepareOnboarding, useOnboardingStore } from '../lib/onboarding/store'
import { Characters } from '../lib/state/characters'

jest.mock('../lib/storage/mmkv', () => ({
    mmkv: { getNumber: jest.fn(), set: jest.fn() },
    createMMKVStorage: () => ({ getItem: () => null, setItem: jest.fn(), removeItem: jest.fn() }),
}))
jest.mock('../lib/state/characters', () => ({
    Characters: {
        useUserStore: require('zustand').create(() => ({
            card: { id: 1, name: 'User', description: '' },
            setCard: jest.fn(),
        })),
        db: { query: { cardList: jest.fn() }, update: { cardFields: jest.fn(async () => {}) } },
        actions: { updateCardImage: jest.fn(async () => {}) },
    },
}))
jest.mock('../lib/engine/api/connectionStore', () => ({
    useConnectionStore: require('zustand').create(() => ({
        connections: [],
        customTemplates: [],
        addConnection: jest.fn(() => 7),
        updateConnection: jest.fn(),
        setActiveConnection: jest.fn(),
    })),
}))
jest.mock('../lib/engine/local/preferences', () => ({
    useLocalPreferences: require('zustand').create(() => ({ setFallbackModelId: jest.fn() })),
}))
jest.mock('../lib/state/appMode', () => ({
    useAppModeStore: require('zustand').create(() => ({
        appMode: 'remote',
        setAppMode: jest.fn(),
    })),
}))
jest.mock('../lib/theme/themeManager', () => ({
    Theme: {
        useColorState: require('zustand').create(() => ({ colorName: 'test', customColors: [] })),
        resolveColor: () => ({ name: 'test' }),
    },
}))
beforeEach(() => {
    jest.clearAllMocks()
    useOnboardingStore.setState(useOnboardingStore.getInitialState())
    useGuideState.setState({ active: undefined, forced: [] })
    useOnboardingStore.setState({ status: undefined, origin: undefined, step: 0 })
    jest.mocked(Characters.db.query.cardList).mockResolvedValue([])
})
test('fresh install is marked in progress before default cards exist', async () => {
    await prepareOnboarding()
    expect(useOnboardingStore.getState().status).toBe('inProgress')
})
test('existing character data skips onboarding', async () => {
    jest.mocked(Characters.db.query.cardList).mockResolvedValue([{ id: 1 }] as never)
    await prepareOnboarding()
    expect(useOnboardingStore.getState().status).toBe('complete')
})
test('interrupted onboarding keeps its step even after startup has created defaults', async () => {
    useOnboardingStore.setState({ status: 'inProgress', step: 3 })
    await prepareOnboarding()
    expect(useOnboardingStore.getState()).toMatchObject({ status: 'inProgress', step: 3 })
    expect(Characters.db.query.cardList).not.toHaveBeenCalled()
})

test('forcing onboarding resets its progress without deleting existing app data', () => {
    useOnboardingStore.setState({
        status: 'complete',
        step: 5,
        connectionId: 3,
        origin: 'legacy',
    })
    useOnboardingStore.getState().restart()
    expect(useOnboardingStore.getState()).toMatchObject({
        status: 'inProgress',
        step: 0,
        connectionId: undefined,
        origin: 'legacy',
    })
    expect(Characters.db.query.cardList).not.toHaveBeenCalled()
})

test('existing completed onboarding without an origin is classified as legacy', async () => {
    useOnboardingStore.setState({ status: 'complete', origin: undefined })
    await prepareOnboarding()
    expect(useOnboardingStore.getState().origin).toBe('legacy')
})

test('persona edits stay in the onboarding draft until Next is pressed', async () => {
    const state = useOnboardingStore.getState()
    state.initialize()
    state.setStep(OnboardingStep.Persona)
    state.setName('New name')
    state.setDescription('New description')
    expect(Characters.db.update.cardFields).not.toHaveBeenCalled()
    await state.next()
    expect(Characters.db.update.cardFields).toHaveBeenCalledWith(1, {
        name: 'New name',
        description: 'New description',
    })
    expect(useOnboardingStore.getState().step).toBe(OnboardingStep.AppMode)
})

test('skipping an unchanged persona does not overwrite the user', async () => {
    const state = useOnboardingStore.getState()
    state.initialize()
    state.setStep(OnboardingStep.Persona)
    await state.next()
    expect(Characters.db.update.cardFields).not.toHaveBeenCalled()
    expect(useOnboardingStore.getState().step).toBe(OnboardingStep.AppMode)
})

test('repeated Next presses save once and advance one step', async () => {
    const state = useOnboardingStore.getState()
    state.initialize()
    state.setStep(OnboardingStep.Persona)
    state.setName('Changed')
    await Promise.all([state.next(), state.next()])
    expect(Characters.db.update.cardFields).toHaveBeenCalledTimes(1)
    expect(useOnboardingStore.getState().step).toBe(OnboardingStep.AppMode)
})

test('onboarding persistence excludes drafts and API keys', () => {
    useOnboardingStore.getState().setConnection({ key: 'secret' } as never)
    const stored = useOnboardingStore.persist.getOptions().partialize!(
        useOnboardingStore.getState()
    )
    expect(stored).toEqual({
        connectionId: undefined,
        origin: undefined,
        status: undefined,
        step: OnboardingStep.Welcome,
    })
})

test.each(['local', 'remote'] as const)(
    'the %s setup has its own navigation path',
    async (mode) => {
        const state = useOnboardingStore.getState()
        state.initialize()
        state.setMode(mode)
        state.setStep(OnboardingStep.AppMode)
        await state.next()
        const setupStep = mode === 'local' ? OnboardingStep.Local : OnboardingStep.Connection
        expect(useOnboardingStore.getState().step).toBe(setupStep)
        await state.next()
        expect(useOnboardingStore.getState().step).toBe(OnboardingStep.Appearance)
        state.back()
        expect(useOnboardingStore.getState().step).toBe(setupStep)
        state.back()
        expect(useOnboardingStore.getState().step).toBe(OnboardingStep.AppMode)
    }
)

test('confirming an onboarding connection stays in the draft until Next', async () => {
    const connections = useConnectionStore.getState()
    jest.mocked(connections.addConnection).mockClear()
    jest.mocked(connections.updateConnection).mockClear()
    const template = defaultTemplates.find((template) => template.name === 'OpenAI')!
    const draft = {
        ...template.defaultValues,
        configName: template.name,
        friendlyName: 'Draft',
        key: 'test-key',
    }
    useOnboardingStore.setState({
        step: OnboardingStep.Connection,
        connectionId: undefined,
        saving: false,
    })
    useOnboardingStore.getState().setConnection(draft)
    expect(connections.addConnection).not.toHaveBeenCalled()
    expect(connections.updateConnection).not.toHaveBeenCalled()
    await useOnboardingStore.getState().next()
    expect(connections.addConnection).toHaveBeenCalledWith(draft)
    expect(useOnboardingStore.getState().step).toBe(OnboardingStep.Appearance)
})
