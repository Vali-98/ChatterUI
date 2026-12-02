import { and, desc, eq, isNotNull, notInArray } from 'drizzle-orm'

import { db } from '@db/db'
import { model_data } from '@db/schema'

export const getLocalModel = (id: number) =>
    db.query.model_data.findFirst({
        where: eq(model_data.id, id),
        with: { mmprojLink: true },
    })
export type LocalModel = NonNullable<Awaited<ReturnType<typeof getLocalModel>>>

export const getRecentlyLoadedModel = () =>
    db.query.model_data.findFirst({
        where: and(
            isNotNull(model_data.last_loaded_at),
            notInArray(model_data.architecture, ['clip', 'llava'])
        ),
        orderBy: [desc(model_data.last_loaded_at), desc(model_data.id)],
        with: { mmprojLink: true },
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
