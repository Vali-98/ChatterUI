import type { AvatarCrop } from '@db/schema'

export const DEFAULT_AVATAR_CROP: AvatarCrop = { x: 0.5, y: 0.5, zoom: 1 }

export const clampCrop = (value: number, min: number, max: number) => {
    'worklet'
    return Math.max(min, Math.min(max, value))
}

export const getAvatarBounds = (
    imageWidth: number,
    imageHeight: number,
    width: number,
    height: number,
    crop: AvatarCrop
) => {
    'worklet'
    const scale = Math.max(width / imageWidth, height / imageHeight) * clampCrop(crop.zoom, 1, 5)
    const renderedWidth = imageWidth * scale
    const renderedHeight = imageHeight * scale
    return {
        width: renderedWidth,
        height: renderedHeight,
        left: -(renderedWidth - width) * clampCrop(crop.x, 0, 1),
        top: -(renderedHeight - height) * clampCrop(crop.y, 0, 1),
    }
}
