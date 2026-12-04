import { create } from 'zustand'
import { persist } from 'zustand/middleware'

import { Storage } from '@lib/constants/storageKeys'
import { createMMKVStorage } from '@lib/storage/MMKV'

export type LocalConfig = {
    context_length: number
    threads: number
    gpu_layers: number
    batch: number
    ctx_shift: boolean
    devices: string[]
}
const defaultConfig: LocalConfig = {
    context_length: 4096,
    threads: 4,
    gpu_layers: 0,
    batch: 512,
    ctx_shift: true,
    devices: [],
}

type LocalPreferences = {
    config: LocalConfig
    warnOnKVMismatch: boolean
    // Explicit onboarding choice or pre-upgrade last selection, before any recorded load.
    fallbackModelId?: number
    setConfig: (config: LocalConfig) => void
    setWarnOnKVMismatch: (enabled: boolean) => void
    setFallbackModelId: (id: number | undefined) => void
}

export const useLocalPreferences = create<LocalPreferences>()(
    persist(
        (set) => ({
            config: defaultConfig,
            warnOnKVMismatch: true,
            setConfig: (config) => set({ config }),
            setWarnOnKVMismatch: (warnOnKVMismatch) => set({ warnOnKVMismatch }),
            setFallbackModelId: (fallbackModelId) => set({ fallbackModelId }),
        }),
        {
            name: Storage.EngineData,
            storage: createMMKVStorage(),
            version: 4,
            migrate: (persisted: unknown) => {
                const previous = persisted as Partial<LocalPreferences> & {
                    lastModel?: { id: number }
                }
                return {
                    config: { ...defaultConfig, ...previous.config },
                    warnOnKVMismatch: previous.warnOnKVMismatch ?? true,
                    fallbackModelId: previous.fallbackModelId ?? previous.lastModel?.id,
                }
            },
            partialize: ({ config, warnOnKVMismatch, fallbackModelId }) => ({
                config,
                warnOnKVMismatch,
                fallbackModelId,
            }),
        }
    )
)
