import { and, desc, eq, isNotNull, isNull, notInArray, or } from 'drizzle-orm'

import { db } from '@db/db'
import { model_data, model_draft_links } from '@db/schema'

import { modelCapabilities, readModelMetadata } from './metadata'
import { assertModelEditable } from './state'

export const getLocalModel = (id: number) =>
    db.query.model_data.findFirst({
        where: eq(model_data.id, id),
        with: { mmprojLink: true, draftLink: true },
    })
export type LocalModel = NonNullable<Awaited<ReturnType<typeof getLocalModel>>>

export const getRecentlyLoadedModel = () =>
    db.query.model_data.findFirst({
        where: and(
            isNotNull(model_data.last_loaded_at),
            notInArray(model_data.architecture, ['clip', 'llava']),
            or(
                isNull(model_data.model_type),
                notInArray(model_data.model_type, ['projector', 'mtp_head'])
            )
        ),
        orderBy: [desc(model_data.last_loaded_at), desc(model_data.id)],
        with: { mmprojLink: true, draftLink: true },
    })

export const recordModelLoaded = (id: number) =>
    db
        .update(model_data)
        .set({ last_loaded_at: Date.now(), last_modified: model_data.last_modified })
        .where(eq(model_data.id, id))

export async function selectLocalModel(options: {
    loaded?: LocalModel
    linkedId?: number
    autoLoad: boolean
    fallbackId?: number
}): Promise<LocalModel> {
    if (options.loaded) return options.loaded
    if (options.linkedId !== undefined) {
        const linked = await getLocalModel(options.linkedId)
        if (!linked) throw new Error('The character-linked model no longer exists')
        return linked
    }
    if (!options.autoLoad) throw new Error('No local model is loaded')
    const recent =
        (await getRecentlyLoadedModel()) ??
        (options.fallbackId !== undefined ? await getLocalModel(options.fallbackId) : undefined)
    if (!recent) throw new Error('No previously loaded model is available')
    return recent
}

export async function refreshModelCapabilities(id: number) {
    const model = await getLocalModel(id)
    if (!model) throw new Error('The model no longer exists')
    if (model.model_type !== null) return model
    const info = await readModelMetadata(model.file_path)
    await db
        .update(model_data)
        .set({ ...modelCapabilities(info, model.file), last_modified: model_data.last_modified })
        .where(eq(model_data.id, id))
    return (await getLocalModel(id))!
}

export async function setSpeculation(
    id: number,
    changes: { speculation_enabled?: boolean; draft_tokens?: number }
) {
    assertModelEditable(id)
    await db.update(model_data).set(changes).where(eq(model_data.id, id))
}

export async function validateDraftPair(target: LocalModel, draft: LocalModel) {
    if (target.id === draft.id || draft.model_type === 'projector')
        throw new Error('Choose a separate language model or MTP head as the draft')
    if (
        target.tokenizer_model &&
        draft.tokenizer_model &&
        target.tokenizer_model !== draft.tokenizer_model
    )
        throw new Error('The draft and target tokenizer types differ')
    if (draft.model_type === 'mtp_head') {
        // The native MTP path asserts on a width mismatch, so reject before native allocation.
        const [targetInfo, draftInfo] = await Promise.all([
            readModelMetadata(target.file_path),
            readModelMetadata(draft.file_path),
        ])
        const width = (info: Record<string, unknown>, arch: string) =>
            Number(info[`${arch}.embedding_length_out`] ?? info[`${arch}.embedding_length`])
        const targetWidth = width(targetInfo, target.architecture)
        const draftWidth = width(draftInfo, draft.architecture)
        if (
            target.architecture !== draft.architecture ||
            !(targetWidth > 0) ||
            targetWidth !== draftWidth
        )
            throw new Error(
                'The MTP head architecture or embedding width does not match the target'
            )
    }
}

export async function linkDraftModel(id: number, draftId: number) {
    assertModelEditable(id)
    const [target, draft] = await Promise.all([
        refreshModelCapabilities(id),
        refreshModelCapabilities(draftId),
    ])
    if (target.model_type !== 'main')
        throw new Error('This model does not use an external draft link')
    await validateDraftPair(target, draft)
    assertModelEditable(id)
    await db
        .insert(model_draft_links)
        .values({ model_id: id, draft_id: draftId })
        .onConflictDoUpdate({ target: model_draft_links.model_id, set: { draft_id: draftId } })
}

export async function unlinkDraftModel(id: number) {
    assertModelEditable(id)
    db.transaction((tx) => {
        tx.delete(model_draft_links).where(eq(model_draft_links.model_id, id)).run()
        tx.update(model_data).set({ speculation_enabled: false }).where(eq(model_data.id, id)).run()
    })
}
