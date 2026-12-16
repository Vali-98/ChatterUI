import { randomUUID } from 'expo-crypto'
import { getDocumentAsync } from 'expo-document-picker'
import { t } from 'i18next'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'

import { AppDirectory } from '@lib/constants/directories'
import { Storage } from '@lib/constants/storageKeys'
import { createMMKVStorage } from '@lib/storage/mmkv'
import { FileOperations } from '@lib/utils/file'

import { Logger } from './logger'

type BackgroundImageStateProps = {
    image?: string
    importImage: () => Promise<void>
    removeImage: () => void
}

export const useBackgroundStore = create<BackgroundImageStateProps>()(
    persist(
        (set, get) => ({
            image: undefined,

            importImage: async () => {
                try {
                    const result = await getDocumentAsync({
                        copyToCacheDirectory: true,
                        type: 'image/*',
                    })
                    if (result.canceled) return
                    const uri = result.assets[0].uri
                    const name = `background-${randomUUID()}-${result.assets[0].name}`
                    const path = AppDirectory.Assets + name
                    if (!(await FileOperations.copyFile({ from: uri, to: path }))) {
                        FileOperations.deleteFile(path)
                        Logger.errorToast(t('common.errors.failedToCopy'))
                        return
                    }
                    const previousImage = get().image
                    set({ image: name })
                    if (previousImage)
                        FileOperations.deleteFile(AppDirectory.Assets + previousImage)
                    Logger.infoToast(t('common.messages.successfullyImported'))
                } catch (e) {
                    Logger.error('Something went wrong with importing: ' + e)
                }
            },
            removeImage: () => {
                const imageName = get().image
                if (imageName) FileOperations.deleteFile(AppDirectory.Assets + imageName)
                set({ image: undefined })
                Logger.warnToast(t('settings.style.messages.backgroundDeleted'))
            },
        }),
        {
            name: Storage.BackgroundImage,
            partialize: (state) => ({ image: state.image }),
            storage: createMMKVStorage(),
            version: 1,
        }
    )
)
