import { t } from 'i18next'
import { Appearance } from 'react-native'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'

import { AppSettings } from '@lib/constants/appSettings'
import { Storage } from '@lib/constants/storageKeys'
import { useConnectionStore } from '@lib/engine/api/connectionStore'
import { defaultTemplates } from '@lib/engine/api/prebuiltTemplates'
import type { ModelListQueryType } from '@lib/engine/local/model'
import { useLocalPreferences } from '@lib/engine/local/preferences'
import { onboardingGuideIds } from '@lib/guides/definitions'
import { useGuideState } from '@lib/guides/state'
import { useAppModeStore } from '@lib/state/appMode'
import { Characters } from '@lib/state/characters'
import { createMMKVStorage, mmkv } from '@lib/storage/mmkv'
import type { ThemeColor } from '@lib/theme/themeColor'
import { Theme } from '@lib/theme/themeManager'

import { isConnectionReady, type ConnectionDraft } from './connection'

// Keep the saved numeric values so existing onboarding progress remains valid.
export enum OnboardingStep {
    Welcome = 0,
    Persona = 1,
    AppMode = 2,
    Connection = 3,
    Appearance = 4,
    Complete = 5,
    Local = 6,
}

type OnboardingStore = {
    status?: 'inProgress' | 'complete'
    origin?: 'fresh' | 'legacy'
    step: OnboardingStep
    connectionId?: number
    initialized: boolean
    name: string
    description: string
    avatar?: string
    initialPersona: { name: string; description: string }
    mode: 'local' | 'remote'
    connection?: ConnectionDraft
    models: ModelListQueryType[]
    theme?: ThemeColor
    themeChosen: boolean
    saving: boolean
    error: string
    initialize: () => void
    setName: (name: string) => void
    setDescription: (description: string) => void
    setAvatar: (avatar: string) => void
    setMode: (mode: 'local' | 'remote') => void
    setConnection: (connection?: ConnectionDraft) => void
    setModels: (models: ModelListQueryType[]) => void
    setTheme: (theme: ThemeColor) => void
    back: () => void
    next: () => Promise<void>
    setStep: (step: OnboardingStep) => void
    setConnectionId: (id: number) => void
    restart: () => void
    complete: () => void
}

export const isOnboardingStepComplete = (state: OnboardingStore) => {
    switch (state.step) {
        case OnboardingStep.Persona:
            return (
                !!state.name.trim() &&
                !!Characters.useUserStore.getState().card &&
                (state.name !== state.initialPersona.name ||
                    state.description !== state.initialPersona.description ||
                    !!state.avatar)
            )
        case OnboardingStep.Local:
            return state.models.length > 0
        case OnboardingStep.Connection: {
            const template = [
                ...defaultTemplates,
                ...useConnectionStore.getState().customTemplates,
            ].find((item) => item.name === state.connection?.configName)
            return isConnectionReady(state.connection, template)
        }
        default:
            return true
    }
}

export const useOnboardingStore = create<OnboardingStore>()(
    persist(
        (set, get) => ({
            status: undefined,
            step: OnboardingStep.Welcome,
            initialized: false,
            name: '',
            description: '',
            initialPersona: { name: '', description: '' },
            mode: 'remote',
            models: [],
            themeChosen: false,
            saving: false,
            error: '',
            initialize: () => {
                if (get().initialized) return
                const user = Characters.useUserStore.getState().card
                const initialPersona = {
                    name: user?.name ?? t('onboarding.namePlaceholder'),
                    description: user?.description ?? '',
                }
                const themes = Theme.useColorState.getState()
                const themeName = themes.useSystemDarkMode
                    ? Appearance.getColorScheme() === 'dark'
                        ? themes.darkColorName
                        : themes.lightColorName
                    : themes.colorName
                set({
                    initialized: true,
                    // Older progress used one setup step for both modes.
                    step:
                        get().step === OnboardingStep.Connection &&
                        useAppModeStore.getState().appMode === 'local'
                            ? OnboardingStep.Local
                            : get().step,
                    initialPersona,
                    ...initialPersona,
                    avatar: undefined,
                    mode:
                        get().step >= OnboardingStep.Connection
                            ? useAppModeStore.getState().appMode
                            : 'remote',
                    connection: useConnectionStore
                        .getState()
                        .connections.find((item) => item.id === get().connectionId),
                    theme: Theme.resolveColor(themeName, themes.customColors),
                    themeChosen: false,
                    models: [],
                    error: '',
                })
            },
            setName: (name) => set({ name }),
            setDescription: (description) => set({ description }),
            setAvatar: (avatar) => set({ avatar }),
            setMode: (mode) => set({ mode }),
            setConnection: (connection) => set({ connection }),
            setModels: (models) => set({ models }),
            setTheme: (theme) => set({ theme, themeChosen: true }),
            back: () => {
                if (get().saving) return
                switch (get().step) {
                    case OnboardingStep.AppMode:
                        set({ step: OnboardingStep.Persona, error: '' })
                        break
                    case OnboardingStep.Connection:
                    case OnboardingStep.Local:
                        set({ step: OnboardingStep.AppMode, error: '' })
                        break
                    case OnboardingStep.Appearance:
                        set({
                            step:
                                get().mode === 'local'
                                    ? OnboardingStep.Local
                                    : OnboardingStep.Connection,
                            error: '',
                        })
                        break
                    case OnboardingStep.Complete:
                        set({ step: OnboardingStep.Appearance, error: '' })
                        break
                }
            },
            next: async () => {
                if (get().saving) return
                set({ saving: true, error: '' })
                const state = get()
                try {
                    switch (state.step) {
                        case OnboardingStep.Welcome:
                            set({ step: OnboardingStep.Persona })
                            return
                        case OnboardingStep.Persona: {
                            const user = Characters.useUserStore.getState().card
                            if (isOnboardingStepComplete(state) && user) {
                                await Characters.db.update.cardFields(user.id, {
                                    name: state.name.trim(),
                                    description: state.description,
                                })
                                if (state.avatar)
                                    await Characters.actions.updateCardImage(user.id, state.avatar)
                                Characters.useUserStore.getState().setCard(user.id)
                            }
                            set({ step: OnboardingStep.AppMode })
                            return
                        }
                        case OnboardingStep.AppMode:
                            useAppModeStore.getState().setAppMode(state.mode)
                            if (state.mode === 'local') mmkv.set(AppSettings.AutoLoadLocal, true)
                            set({
                                step:
                                    state.mode === 'local'
                                        ? OnboardingStep.Local
                                        : OnboardingStep.Connection,
                            })
                            return
                        case OnboardingStep.Connection:
                            if (isOnboardingStepComplete(state) && state.connection) {
                                const connections = useConnectionStore.getState()
                                const existing = connections.connections.find(
                                    (item) => item.id === state.connectionId
                                )
                                if (existing) {
                                    connections.updateConnection(existing.id, state.connection)
                                    connections.setActiveConnection(existing.id)
                                } else
                                    set({
                                        connectionId: connections.addConnection(state.connection),
                                    })
                            }
                            set({ step: OnboardingStep.Appearance })
                            return
                        case OnboardingStep.Local:
                            if (state.models.length) {
                                const preferences = useLocalPreferences.getState()
                                const model =
                                    state.models.find(
                                        (item) => item.id === preferences.fallbackModelId
                                    ) ?? state.models[0]
                                preferences.setFallbackModelId(model.id)
                                mmkv.set(AppSettings.AutoLoadLocal, true)
                            }
                            set({ step: OnboardingStep.Appearance })
                            return
                        case OnboardingStep.Appearance:
                            if (state.themeChosen && state.theme) {
                                const themes = Theme.useColorState.getState()
                                themes.setUseSystemDarkMode(false)
                                themes.setColor(state.theme)
                            }
                            set({ step: OnboardingStep.Complete })
                            return
                        case OnboardingStep.Complete:
                            set({ status: 'complete', connection: undefined })
                            return
                    }
                } catch (error) {
                    set({ error: error instanceof Error ? error.message : String(error) })
                } finally {
                    set({ saving: false })
                }
            },
            setStep: (step) => set({ step }),
            setConnectionId: (connectionId) => set({ connectionId }),
            restart: () => {
                useGuideState.getState().replay(onboardingGuideIds)
                set({
                    status: 'inProgress',
                    step: OnboardingStep.Welcome,
                    connectionId: undefined,
                    connection: undefined,
                    initialized: false,
                })
            },
            complete: () => set({ status: 'complete', connection: undefined }),
        }),
        {
            name: Storage.Onboarding,
            storage: createMMKVStorage(),
            // Drafts (including API keys) live in memory; only completed steps survive restarts.
            partialize: (state) => ({
                status: state.status,
                origin: state.origin,
                step: state.step,
                connectionId: state.connectionId,
            }),
        }
    )
)

// Run before startup creates default users/cards, so fresh installs stay distinguishable.
export const prepareOnboarding = async () => {
    const state = useOnboardingStore.getState()
    if (state.status) {
        // Older installs with no origin should not suddenly receive the basic tutorials.
        if (!state.origin)
            useOnboardingStore.setState({
                origin: state.status === 'inProgress' ? 'fresh' : 'legacy',
            })
        return
    }
    const cards = await Characters.db.query.cardList()
    const users = await Characters.db.query.cardList({ type: 'user' })
    const legacy = cards.length > 0 || users.length > 0
    useOnboardingStore.setState({
        status: legacy ? 'complete' : 'inProgress',
        origin: legacy ? 'legacy' : 'fresh',
    })
}
