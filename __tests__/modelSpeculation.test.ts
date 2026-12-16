import fs from 'fs'
import path from 'path'

import { isProjector, isMTPHead, modelCapabilities } from '../lib/state/models/metadata'

jest.mock('@vali98/react-native-fs', () => ({ closeFd: jest.fn(), getContentFd: jest.fn() }))
jest.mock('cui-llama.rn', () => ({ loadLlamaModelInfo: jest.fn() }))

test('NextN capability does not misclassify a filename-designated MTP head as a complete model', () => {
    const info = {
        'general.architecture': 'qwen35',
        'general.type': 'model',
        'qwen35.nextn_predict_layers': '1',
        'tokenizer.ggml.model': 'gpt2',
    }
    expect(modelCapabilities(info, 'Qwen-Q4_K_M.gguf')).toEqual({
        model_type: 'main_with_nextn',
        tokenizer_model: 'gpt2',
    })
    expect(modelCapabilities(info, 'folder/MTP-Qwen-Q8_0.gguf').model_type).toBe('mtp_head')
})

test('projector metadata is recognized independently of its filename', () => {
    expect(modelCapabilities({ 'general.type': 'mmproj' }, 'encoder.gguf').model_type).toBe(
        'projector'
    )
    expect(modelCapabilities({ 'general.architecture': 'clip' }, 'encoder.gguf').model_type).toBe(
        'projector'
    )
    expect(
        modelCapabilities({ 'clip.vision.projector_type': 'qwen2vl_merger' }, 'encoder.gguf')
            .model_type
    ).toBe('projector')
})

test('the migration preserves existing models and enforces draft-link ownership and cascade deletion', () => {
    const { DatabaseSync } = process.getBuiltinModule('node:sqlite')!
    const database = new DatabaseSync(':memory:')
    try {
        database.exec(
            'PRAGMA foreign_keys = ON; CREATE TABLE model_data (id INTEGER PRIMARY KEY); INSERT INTO model_data VALUES (1), (2), (3);'
        )
        database.exec(
            fs.readFileSync(
                path.join(__dirname, '../db/migrations/0030_model_speculation.sql'),
                'utf8'
            )
        )
        expect(database.prepare('SELECT * FROM model_data WHERE id=1').get()).toMatchObject({
            id: 1,
            model_type: null,
            tokenizer_model: null,
            speculation_enabled: 0,
            draft_tokens: 3,
        })
        expect(() => database.exec('INSERT INTO model_draft_links VALUES (1, 1)')).toThrow()
        database.exec('INSERT INTO model_draft_links VALUES (1, 2)')
        expect(() => database.exec('INSERT INTO model_draft_links VALUES (1, 3)')).toThrow()
        database.exec('DELETE FROM model_data WHERE id=2')
        expect(database.prepare('SELECT * FROM model_draft_links').all()).toEqual([])
        expect(database.prepare('SELECT id FROM model_data WHERE id=1').get()).toEqual({ id: 1 })
    } finally {
        database.close()
    }
})

test('UI role predicates retain stored types, legacy architectures and filename hints', () => {
    expect(
        isProjector({ model_type: 'projector', architecture: 'unknown', file: 'encoder.gguf' })
    ).toBe(true)
    expect(isProjector({ model_type: null, architecture: 'clip', file: 'encoder.gguf' })).toBe(true)
    expect(
        isProjector({ model_type: null, architecture: 'unknown', file: 'MMPROJ-model.gguf' })
    ).toBe(true)
    expect(isProjector({ model_type: 'main', architecture: 'llama', file: 'model.gguf' })).toBe(
        false
    )
    expect(isMTPHead({ model_type: 'mtp_head', file: 'head.gguf' })).toBe(true)
    expect(isMTPHead({ model_type: null, file: 'folder/MTP-model.gguf' })).toBe(true)
    expect(isMTPHead({ model_type: 'main_with_nextn', file: 'model.gguf' })).toBe(false)
})
