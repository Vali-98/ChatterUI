import type { LlamaContext, NativeSpeculativeParams } from 'cui-llama.rn'
import { create } from 'zustand'

import type { LocalModel } from '@lib/state/models/types'

import { useLocalModelResourceState } from './operations'
import type { LocalConfig } from './preferences'

export type LocalSession = {
    context: LlamaContext
    model: LocalModel
    projector?: LocalModel
    draft?: LocalModel
    speculation?: NativeSpeculativeParams
    config: LocalConfig
}

export const useLocalRuntime = create<{ session?: LocalSession }>(() => ({}))

export function assertModelEditable(id: number) {
    const session = useLocalRuntime.getState().session
    if (
        useLocalModelResourceState.getState().operations > 0 ||
        [session?.model.id, session?.projector?.id, session?.draft?.id].includes(id)
    )
        throw new Error('Unload the model before editing its configuration')
}
