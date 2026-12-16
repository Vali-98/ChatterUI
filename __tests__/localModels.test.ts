import { db } from '../db/db'
import { selectLocalModel } from '../lib/engine/local/selection'
import { validateDraftPair } from '../lib/state/models/actions'
import type { LocalModel } from '../lib/state/models/types'

jest.mock('../db/db', () => ({
    db: { query: { model_data: { findFirst: jest.fn() } }, run: jest.fn() },
}))
jest.mock('../lib/state/models/metadata', () => ({
    readModelMetadata: jest.fn(),
    modelCapabilities: jest.fn(),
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

test('draft tokenizer types are a preflight filter, not just vocabulary sizes', async () => {
    await expect(
        validateDraftPair(
            { id: 1, tokenizer_model: 'llama' } as LocalModel,
            { id: 2, model_type: 'main', tokenizer_model: 'gpt2' } as LocalModel
        )
    ).rejects.toThrow('tokenizer types differ')
})

test('MTP head width mismatches are rejected before native assertions', async () => {
    const { readModelMetadata } = require('../lib/state/models/metadata')
    readModelMetadata.mockResolvedValueOnce({ 'qwen35.embedding_length': 2560 })
    readModelMetadata.mockResolvedValueOnce({ 'qwen35.embedding_length': 2048 })
    await expect(
        validateDraftPair(
            { id: 1, architecture: 'qwen35', tokenizer_model: 'gpt2' } as LocalModel,
            {
                id: 2,
                model_type: 'mtp_head',
                architecture: 'qwen35',
                tokenizer_model: 'gpt2',
            } as LocalModel
        )
    ).rejects.toThrow('embedding width')
})

jest.mock('../lib/utils/file', () => ({}))
jest.mock('@vali98/react-native-fs', () => ({}))

jest.mock('../lib/state/logger', () => ({ Logger: { errorToast: jest.fn() } }))
