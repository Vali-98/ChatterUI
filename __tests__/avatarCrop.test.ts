import { DEFAULT_AVATAR_CROP, getAvatarBounds } from '../lib/utils/avatarCrop'

test('default framing matches a centered square crop for landscape and portrait images', () => {
    expect(getAvatarBounds(400, 200, 100, 100, DEFAULT_AVATAR_CROP)).toEqual({
        width: 200,
        height: 100,
        left: -50,
        top: -0,
    })
    expect(getAvatarBounds(200, 400, 100, 100, DEFAULT_AVATAR_CROP)).toEqual({
        width: 100,
        height: 200,
        left: -0,
        top: -50,
    })
})

test('zoom enables framing a square image and offsets stay within the image edges', () => {
    expect(getAvatarBounds(200, 200, 100, 100, { x: 0, y: 1, zoom: 2 })).toEqual({
        width: 200,
        height: 200,
        left: -0,
        top: -100,
    })
    expect(getAvatarBounds(200, 200, 100, 100, { x: -1, y: 2, zoom: 10 })).toEqual({
        width: 500,
        height: 500,
        left: -0,
        top: -400,
    })
})

test('a saved crop shows the same portion at editor and avatar sizes', () => {
    const crop = { x: 0.2, y: 0.7, zoom: 2.5 }
    const editor = getAvatarBounds(800, 1200, 320, 320, crop)
    const avatar = getAvatarBounds(800, 1200, 48, 48, crop)
    for (const key of ['width', 'height', 'left', 'top'] as const) {
        expect(avatar[key] / 48).toBeCloseTo(editor[key] / 320)
    }
})
