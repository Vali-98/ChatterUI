import { t } from 'i18next'
import { useCallback } from 'react'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { useShallow } from 'zustand/react/shallow'

import Alert from '@components/views/Alert'
import { Storage } from '@lib/constants/storageKeys'
import { useGenerationQueue } from '@lib/engine/generation/store'
import { useLocalModelResourceState } from '@lib/engine/Local/operations'
import { localRuntime, useLocalRuntime } from '@lib/engine/Local/runtime'
import { createMMKVStorage } from '@lib/storage/MMKV'

import { Logger } from './Logger'

type AppMode = 'local' | 'remote'

type AppModeStateProps = {
    appMode: AppMode
    setAppMode: (mode: AppMode) => void
}

const canSwitchMode = () => {
    if (
        Object.keys(useGenerationQueue.getState().generations).length > 0 ||
        useLocalModelResourceState.getState().operations > 0
    ) {
        Logger.infoToast(t('common.errors.cannotSwitchModeWhileBusy'))
        return false
    }
    return true
}

export const useAppModeStore = create<AppModeStateProps>()(
    persist(
        (set, get) => ({
            appMode: 'local',
            setAppMode: (mode) => {
                if (mode === get().appMode || !canSwitchMode()) return
                set({ appMode: mode })
            },
        }),
        {
            name: Storage.AppMode,
            storage: createMMKVStorage(),
            partialize: (state) => ({ appMode: state.appMode }),
            version: 1,
        }
    )
)

export const useAppMode = () => {
    const { appMode, setAppMode: setAppModeInternal } = useAppModeStore(
        useShallow((state) => ({
            appMode: state.appMode,
            setAppMode: state.setAppMode,
        }))
    )
    const context = useLocalRuntime((state) => state.session?.context)

    const setAppMode = useCallback(
        (mode: AppMode) => {
            if (mode === useAppModeStore.getState().appMode || !canSwitchMode()) return
            if (!!context && mode === 'remote') {
                Alert.alert({
                    title: 'Model Loaded',
                    description:
                        'A model is currently loaded. Do you want to unload it before swapping modes?',
                    buttons: [
                        {
                            label: 'Swap Anyways',
                            onPress: async () => {
                                setAppModeInternal(mode)
                            },
                            type: 'warning',
                        },
                        { label: 'Cancel' },
                        {
                            label: 'Unload',
                            onPress: async () => {
                                await localRuntime.unload()
                                setAppModeInternal(mode)
                            },
                        },
                    ],
                })
            } else {
                setAppModeInternal(mode)
            }
        },
        [context, setAppModeInternal]
    )

    return { appMode, setAppMode }
}
