import { create } from 'zustand'
import { persist } from 'zustand/middleware'

import { db as database } from '@db/db'
import { instructs } from '@db/schema'
import { Storage } from '@lib/constants/storageKeys'
import { CharacterLinks } from '@lib/state/characters/links'
import { Logger } from '@lib/state/Logger'
import { createMMKVStorage } from '@lib/storage/MMKV'

import { defaultInstructs, defaultSystemPromptFormat } from './defaults'
import type { InstructType, LegacyInstruct } from './types'

export { defaultSystemPromptFormat } from './defaults'
export type { InstructType, InstructTokenCache } from './types'

const normalizePreset = (input: Partial<LegacyInstruct> | InstructType): InstructType => {
    const preset = { ...defaultInstructs[0] } as InstructType
    const source = input as Partial<LegacyInstruct> & Partial<InstructType>
    for (const key of Object.keys(preset) as (keyof InstructType)[]) {
        if (key === 'stop_sequence' || key === 'prompt_format') continue
        if (source[key] !== undefined) Object.assign(preset, { [key]: source[key] })
    }
    preset.id = source.id
    preset.prompt_format =
        source.prompt_format ?? source.system_prompt_format ?? defaultSystemPromptFormat
    const stops: unknown = input.stop_sequence
    preset.stop_sequence = Array.isArray(stops)
        ? [...stops]
        : typeof stops === 'string'
          ? stops.split(',').filter(Boolean)
          : []
    return preset
}

type InstructState = {
    presets: (InstructType & { id: number })[]
    activePresetId: number | null
    nextPresetId: number
    initialized: boolean
    legacyActive?: Partial<LegacyInstruct>
    // Runtime alias of the selected record; never separately persisted.
    data: InstructType | undefined
    load: (id: number) => void
    setData: (preset: InstructType) => void
    add: (preset: InstructType) => number
    remove: (id: number) => Promise<void>
}

export namespace Instructs {
    export const defaultInstruct = defaultInstructs[0]
    export const useInstruct = create<InstructState>()(
        persist(
            (set, get) => ({
                presets: [],
                activePresetId: null,
                nextPresetId: 1,
                initialized: false,
                data: undefined,
                load: (id) => {
                    const data = get().presets.find((preset) => preset.id === id)
                    if (data) set({ activePresetId: id, data })
                },
                setData: (input) => {
                    if (input.id === undefined) return
                    const preset = { ...normalizePreset(input), id: input.id }
                    set((state) => ({
                        presets: state.presets.map((item) =>
                            item.id === preset.id ? preset : item
                        ),
                        data: state.activePresetId === preset.id ? preset : state.data,
                    }))
                },
                add: (input) => {
                    const id = get().nextPresetId
                    const preset = { ...normalizePreset(input), id }
                    set((state) => ({ presets: [...state.presets, preset], nextPresetId: id + 1 }))
                    return id
                },
                remove: async (id) => {
                    if (get().presets.length <= 1) return
                    await CharacterLinks.db.delete.linksByTarget({ type: 'instruct_id', value: id })
                    set((state) => {
                        const presets = state.presets.filter((preset) => preset.id !== id)
                        const data = state.activePresetId === id ? presets[0] : state.data
                        return { presets, data, activePresetId: data?.id ?? null }
                    })
                },
            }),
            {
                name: Storage.Instruct,
                version: 8,
                storage: createMMKVStorage(),
                partialize: ({
                    presets,
                    activePresetId,
                    nextPresetId,
                    initialized,
                    legacyActive,
                }) => ({
                    presets,
                    activePresetId,
                    nextPresetId,
                    initialized,
                    ...(legacyActive && { legacyActive }),
                }),
                migrate: (persisted) => {
                    const old = persisted as { data?: Partial<LegacyInstruct> }
                    return {
                        presets: [],
                        activePresetId: old.data?.id ?? null,
                        nextPresetId: 1,
                        initialized: false,
                        legacyActive: old.data,
                    }
                },
                merge: (persisted, current) => {
                    const state = { ...current, ...(persisted as Partial<InstructState>) }
                    state.data =
                        state.presets.find((preset) => preset.id === state.activePresetId) ??
                        state.presets[0]
                    state.activePresetId = state.data?.id ?? state.activePresetId
                    return state
                },
            }
        )
    )

    // Called after SQLite schema migrations. A restored v7 preference envelope takes this path too.
    export const initialize = () => {
        const state = useInstruct.getState()
        if (state.initialized) return
        Logger.info('[FORMATTING] Migrating SQLite presets to MMKV')
        try {
            const rows = database.select().from(instructs).all()
            const presets = rows.map((row) => ({
                ...normalizePreset(
                    row.id === state.legacyActive?.id ? { ...row, ...state.legacyActive } : row
                ),
                id: row.id,
            }))
            if (
                state.legacyActive &&
                !presets.some((preset) => preset.id === state.legacyActive?.id)
            ) {
                const active = normalizePreset(state.legacyActive)
                presets.push({
                    ...active,
                    id: active.id ?? Math.max(0, ...presets.map((preset) => preset.id)) + 1,
                })
            }
            if (!presets.length)
                presets.push(
                    ...defaultInstructs.map((preset, index) => ({
                        ...normalizePreset(preset),
                        id: index + 1,
                    }))
                )
            const data = presets.find((preset) => preset.id === state.activePresetId) ?? presets[0]
            useInstruct.setState({
                presets,
                activePresetId: data.id!,
                nextPresetId: Math.max(...presets.map((preset) => preset.id!)) + 1,
                data,
                legacyActive: undefined,
                initialized: true,
            })
            Logger.info(`[FORMATTING] Migration complete: ${presets.length} presets`)
        } catch (error) {
            Logger.error('[FORMATTING] Preset migration failed')
            Logger.error(error)
            throw error
        }
    }

    export const generateInitialDefaults = () => {
        for (const preset of defaultInstructs) {
            if (!useInstruct.getState().presets.some((item) => item.name === preset.name))
                useInstruct.getState().add(preset)
        }
    }
}
