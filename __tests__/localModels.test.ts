import { db } from '../db/db'
import { selectLocalModel, type LocalModel } from '../lib/engine/Local/models'

jest.mock('../db/db', () => ({
    db: { query: { model_data: { findFirst: jest.fn() } }, run: jest.fn() },
}))
const lookup = jest.mocked(db.query.model_data.findFirst)
beforeEach(() => lookup.mockReset())

test('keeps the loaded model ahead of character links', async () => {
    const loaded = { id: 1 } as LocalModel
    await expect(selectLocalModel({ loaded, linkedId: 2, autoLoad: true })).resolves.toBe(loaded)
    expect(lookup).not.toHaveBeenCalled()
})

test('a broken character link fails rather than silently selecting a different model', async () => {
    lookup.mockResolvedValueOnce(undefined)
    await expect(selectLocalModel({ linkedId: 2, autoLoad: true })).rejects.toThrow(
        'character-linked'
    )
    expect(lookup).toHaveBeenCalledTimes(1)
})

test('without auto-load or a link, does not select any installed model', async () => {
    await expect(selectLocalModel({ autoLoad: false })).rejects.toThrow('No local model')
    expect(lookup).not.toHaveBeenCalled()
})

test('auto-load falls back to the recent-model database lookup', async () => {
    const recent = { id: 3 } as LocalModel
    lookup.mockResolvedValueOnce(recent)
    await expect(selectLocalModel({ autoLoad: true })).resolves.toBe(recent)
    expect(lookup).toHaveBeenCalledTimes(1)
})
