import type { ModelDataType } from '@db/schema'

import type { db } from './db'

export type ModelData = Omit<
    ModelDataType,
    | 'id'
    | 'create_date'
    | 'last_modified'
    | 'last_loaded_at'
    | 'model_type'
    | 'tokenizer_model'
    | 'speculation_enabled'
    | 'draft_tokens'
>
export type LocalModel = NonNullable<Awaited<ReturnType<typeof db.query.model>>>
