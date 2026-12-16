import { db } from '@lib/state/models/db'
import type { LocalModel } from '@lib/state/models/types'

export async function selectLocalModel(options: {
    loaded?: LocalModel
    linkedId?: number
    autoLoad: boolean
    fallbackId?: number
}): Promise<LocalModel> {
    if (options.loaded) return options.loaded
    if (options.linkedId !== undefined) {
        const linked = await db.query.model(options.linkedId)
        if (!linked) throw new Error('The character-linked model no longer exists')
        return linked
    }
    if (!options.autoLoad) throw new Error('No local model is loaded')
    const recent =
        (await db.query.recentModel()) ??
        (options.fallbackId !== undefined ? await db.query.model(options.fallbackId) : undefined)
    if (!recent) throw new Error('No previously loaded model is available')
    return recent
}
