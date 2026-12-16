import * as modelActions from './actions'
import { db as modelDb } from './db'
import * as metadata from './metadata'

export type { LocalModel, ModelData } from './types'

export namespace Model {
    export const db = modelDb
    export const actions = modelActions
    export const isProjector = metadata.isProjector
    export const isMTPHead = metadata.isMTPHead
    export const isInitialEntry = metadata.isInitialEntry
}
