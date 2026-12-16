import { Paths } from 'expo-file-system'

import { FileOperations } from '@lib/utils/file'

export const getCardImageUri = (imageId: number) => `${Paths.document.uri}characters/${imageId}.png`

let lastImageId = 0

export const createImageId = (...reservedImageIds: number[]) => {
    let id = Math.max(Date.now(), lastImageId + 1)
    while (reservedImageIds.includes(id) || FileOperations.fileExists(getCardImageUri(id))) id++
    lastImageId = id
    return id
}

export const deleteImageFile = async (imageId: number) => {
    if (imageId < 0) return
    if (!(await FileOperations.deleteFile(getCardImageUri(imageId))))
        throw new Error('Failed to delete character image')
}

export const copyImageFile = async (imageId: number, imageUri: string) => {
    if (!(await FileOperations.copyFile({ from: imageUri, to: getCardImageUri(imageId) }))) {
        throw new Error('Failed to copy character image')
    }
}
