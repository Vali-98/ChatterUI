import { create } from 'zustand'

type ModelBrowserState = {
    search: string
    setSearch: (search: string) => void
}

export const useModelBrowserStore = create<ModelBrowserState>((set) => ({
    search: '',
    setSearch: (search) => set({ search }),
}))
