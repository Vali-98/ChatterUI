import { FileOperations } from '@lib/utils/file'

import { db as dbInternal } from './db'
import { lorebookImportSchema } from './schema'
import { Logger } from '../logger'

export namespace Lorebooks {
    export const db = dbInternal

    export const importFromJSON = async () => {
        try {
            const file = await FileOperations.pickJSON()
            if (!file.success) return
            const lorebook = lorebookImportSchema.safeParse(file.data)
            if (lorebook.error) {
                Logger.error(lorebook.error.issues.map((item) => item.message).join('\n'))
                throw new Error('Incorrect Lorebook Schema')
            }
            await Lorebooks.db.mutate.importFromJSON(lorebook.data)
            Logger.info('Lorebook Imported')
        } catch (e) {
            Logger.errorToast('Failed to import Lorebook', e)
        }
    }

    export const exportToJSON = async (id: number) => {
        try {
            const lorebook = await db.query.lorebookWithEntries(id)
            if (!lorebook) return

            await FileOperations.saveStringToDownload(
                JSON.stringify(lorebook),
                lorebook.name + '.json',
                'utf8'
            )
            Logger.infoToast('Lorebook Exported')
        } catch (e) {
            Logger.errorToast('Failed to export Lorebook', e)
        }
    }
}
