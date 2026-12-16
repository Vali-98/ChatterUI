import { and, desc, eq, inArray, isNotNull, isNull, notInArray, or } from 'drizzle-orm'

import { db as database } from '@db/db'
import { model_data, model_draft_links, model_mmproj_links, type ModelDataType } from '@db/schema'

import { mmprojArchitectures } from './ggml'

namespace query {
    export const model = (id: number) =>
        database.query.model_data.findFirst({
            where: eq(model_data.id, id),
            with: { mmprojLink: true, draftLink: true },
        })
    export const models = () => database.query.model_data.findMany()
    export const recentModel = () =>
        database.query.model_data.findFirst({
            where: and(
                isNotNull(model_data.last_loaded_at),
                notInArray(model_data.architecture, mmprojArchitectures),
                or(
                    isNull(model_data.model_type),
                    notInArray(model_data.model_type, ['projector', 'mtp_head'])
                )
            ),
            orderBy: [desc(model_data.last_loaded_at), desc(model_data.id)],
            with: { mmprojLink: true, draftLink: true },
        })
}

namespace live {
    export const models = (options: { includeMTPHeads?: boolean } = {}) =>
        database.query.model_data.findMany({
            where: and(
                notInArray(model_data.architecture, mmprojArchitectures),
                or(
                    isNull(model_data.model_type),
                    inArray(
                        model_data.model_type,
                        options.includeMTPHeads
                            ? ['main', 'main_with_nextn', 'mtp_head']
                            : ['main', 'main_with_nextn']
                    )
                )
            ),
            with: { mmprojLink: true, draftLink: true },
        })
    export const projectors = () =>
        database.query.model_data.findMany({
            where: or(
                eq(model_data.model_type, 'projector'),
                inArray(model_data.architecture, mmprojArchitectures)
            ),
            with: { mmprojLink: true, draftLink: true },
        })
}

namespace create {
    export const model = (filename: string, filePath: string) =>
        database
            .insert(model_data)
            .values({
                context_length: 0,
                file: filename,
                file_path: filePath,
                name: 'N/A',
                file_size: 0,
                params: 'N/A',
                quantization: '-1',
                architecture: 'N/A',
            })
            .returning({ id: model_data.id })
    export const projectorLink = (modelId: number, projectorId: number) =>
        database.insert(model_mmproj_links).values({
            model_id: modelId,
            mmproj_id: projectorId,
        })
    export const draftLink = (modelId: number, draftId: number) =>
        database
            .insert(model_draft_links)
            .values({ model_id: modelId, draft_id: draftId })
            .onConflictDoUpdate({ target: model_draft_links.model_id, set: { draft_id: draftId } })
}

namespace update {
    export const fields = (id: number, changes: Partial<Omit<ModelDataType, 'id'>>) =>
        database.update(model_data).set(changes).where(eq(model_data.id, id))
    export const capabilities = (
        id: number,
        changes: Pick<ModelDataType, 'model_type' | 'tokenizer_model'>
    ) =>
        database
            .update(model_data)
            .set({ ...changes, last_modified: model_data.last_modified })
            .where(eq(model_data.id, id))
    export const loaded = (id: number) =>
        database
            .update(model_data)
            .set({ last_loaded_at: Date.now(), last_modified: model_data.last_modified })
            .where(eq(model_data.id, id))
    export const disableDraftDependents = (id: number) =>
        database
            .update(model_data)
            .set({ speculation_enabled: false })
            .where(
                inArray(
                    model_data.id,
                    database
                        .select({ id: model_draft_links.model_id })
                        .from(model_draft_links)
                        .where(eq(model_draft_links.draft_id, id))
                )
            )
}

namespace remove {
    export const model = (id: number) => database.delete(model_data).where(eq(model_data.id, id))
    export const projectorLink = (id: number) =>
        database.delete(model_mmproj_links).where(eq(model_mmproj_links.model_id, id))
    export const draftLink = (id: number) =>
        database.transaction((tx) => {
            tx.delete(model_draft_links).where(eq(model_draft_links.model_id, id)).run()
            tx.update(model_data)
                .set({ speculation_enabled: false })
                .where(eq(model_data.id, id))
                .run()
        })
}

export const db = { query, live, create, update, delete: remove }
