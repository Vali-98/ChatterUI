import { act } from 'react'

import Alert from '../components/views/Alert'
import { useAppMode, useAppModeStore } from '../lib/state/AppMode'
import { Logger } from '../lib/state/Logger'

let mockGenerations: Record<number, object> = {}
let mockModelOperations = 0
jest.mock('../lib/engine/generation/store', () => ({
    useGenerationQueue: { getState: () => ({ generations: mockGenerations }) },
}))
jest.mock('../lib/engine/Local/operations', () => ({
    useLocalModelResourceState: { getState: () => ({ operations: mockModelOperations }) },
}))
jest.mock('../lib/engine/Local/runtime', () => ({
    localRuntime: { unload: jest.fn(async () => {}) },
    useLocalRuntime: (select: (state: object) => unknown) => select({ session: { context: {} } }),
}))
jest.mock('../lib/storage/MMKV', () => ({
    createMMKVStorage: () => ({ getItem: () => null, setItem: jest.fn(), removeItem: jest.fn() }),
}))
jest.mock('../lib/state/Logger', () => ({ Logger: { infoToast: jest.fn() } }))
jest.mock('../components/views/Alert', () => ({
    __esModule: true,
    default: { alert: jest.fn() },
}))
const { create } = require('react-test-renderer')
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

beforeEach(() => {
    jest.clearAllMocks()
    mockGenerations = {}
    mockModelOperations = 0
    useAppModeStore.setState({ appMode: 'local' })
})

test('generation blocks mode changes until its complete operation has finished', () => {
    mockGenerations = { 1: { stage: 'saving' } }
    useAppModeStore.getState().setAppMode('remote')
    expect(useAppModeStore.getState().appMode).toBe('local')
    expect(Logger.infoToast).toHaveBeenCalledTimes(1)
    mockGenerations = {}
    useAppModeStore.getState().setAppMode('remote')
    expect(useAppModeStore.getState().appMode).toBe('remote')
})

test('model operations block mode changes but choosing the current mode does nothing', () => {
    mockModelOperations = 1
    useAppModeStore.getState().setAppMode('local')
    expect(Logger.infoToast).not.toHaveBeenCalled()
    useAppModeStore.getState().setAppMode('remote')
    expect(useAppModeStore.getState().appMode).toBe('local')
    expect(Logger.infoToast).toHaveBeenCalledTimes(1)
    mockModelOperations = 0
    useAppModeStore.getState().setAppMode('remote')
    expect(useAppModeStore.getState().appMode).toBe('remote')
})

test('the drawer mode control shows a busy toast before offering to unload the model', async () => {
    let switchMode!: ReturnType<typeof useAppMode>['setAppMode']
    const Consumer = () => {
        switchMode = useAppMode().setAppMode
        return null
    }
    let screen: ReturnType<typeof create>
    await act(async () => {
        screen = create(<Consumer />)
    })
    mockGenerations = { 1: {} }
    await act(async () => switchMode('remote'))
    expect(Alert.alert).not.toHaveBeenCalled()
    expect(Logger.infoToast).toHaveBeenCalledTimes(1)
    expect(useAppModeStore.getState().appMode).toBe('local')
    await act(async () => screen.unmount())
})
