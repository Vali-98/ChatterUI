import { Storage } from '../lib/constants/storageKeys'
import { useLocalPreferences } from '../lib/engine/local/preferences'
import { useLocalSessionState, sessionFile } from '../lib/engine/local/sessions'

jest.mock('../lib/storage/mmkv', () => ({
    createMMKVStorage: () => ({
        getItem: (key: string) => {
            if (key === 'storage-local-model-preferences')
                return {
                    version: 3,
                    state: {
                        config: {
                            context_length: 8192,
                            threads: 6,
                            gpu_layers: 20,
                            batch: 256,
                            ctx_shift: false,
                            devices: ['CPU'],
                        },
                        lastModel: {
                            id: 7,
                            file_path: 'file:///old/model.gguf',
                            name: 'Previous model',
                        },
                    },
                }
            if (key === 'storage-local-kv')
                return { version: 1, state: { kvCacheTokens: [10, 20, 30] } }
            return null
        },
        setItem: jest.fn(),
        removeItem: jest.fn(),
    }),
}))
jest.mock('../lib/engine/local/runtime', () => ({ tokenizeLocal: jest.fn() }))
jest.mock('../lib/utils/file', () => ({}))
jest.mock('../lib/constants/directories', () => ({
    AppDirectory: { SessionPath: 'file:///session/' },
}))
jest.mock('expo-file-system', () => ({ Directory: jest.fn() }))

test('engine upgrade preserves load settings and replaces the old model snapshot with its ID', () => {
    expect(useLocalPreferences.getState()).toMatchObject({
        config: {
            context_length: 8192,
            threads: 6,
            gpu_layers: 20,
            batch: 256,
            ctx_shift: false,
            devices: ['CPU'],
        },
        fallbackModelId: 7,
        warnOnKVMismatch: true,
    })
    expect(useLocalPreferences.getState()).not.toHaveProperty('lastModel')
    expect(useLocalPreferences.persist.getOptions().name).toBe(Storage.EngineData)
})

test('KV upgrade keeps the saved tokens and original session file', () => {
    expect(useLocalSessionState.getState().tokens).toEqual([10, 20, 30])
    expect(useLocalSessionState.getState().restoredContext).toBeUndefined()
    expect(useLocalSessionState.persist.getOptions().name).toBe(Storage.KV)
    expect(sessionFile).toBe('file:///session/llama-session.bin')
})
