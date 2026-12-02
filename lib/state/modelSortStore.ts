import { create } from 'zustand'
import { persist } from 'zustand/middleware'

import { Storage } from '@lib/constants/storageKeys'
import { createMMKVStorage } from '@lib/storage/MMKV'

type ModelSortState = {
    sortBy: 'created' | 'recent' | 'name'
    ascending: boolean
    setSortBy: (sortBy: ModelSortState['sortBy']) => void
    toggleDirection: () => void
}

export const useModelSortStore = create<ModelSortState>()(
    persist(
        (set) => ({
            sortBy: 'created',
            ascending: false,
            setSortBy: (sortBy) => set({ sortBy }),
            toggleDirection: () => set((state) => ({ ascending: !state.ascending })),
        }),
        {
            name: Storage.ModelSort,
            storage: createMMKVStorage(),
            partialize: ({ sortBy, ascending }) => ({ sortBy, ascending }),
        }
    )
)
