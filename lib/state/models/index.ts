import * as modelActions from './actions'
import { db as modelDb } from './db'
import { isMMPROJ as isProjector } from './ggml'
import { isInitialEntry as isIncomplete } from './metadata'

export type { LocalModel, ModelData } from './types'

export namespace Model {
    export const db = modelDb
    export const actions = modelActions
    export const isMMPROJ = isProjector
    export const isInitialEntry = isIncomplete
}
