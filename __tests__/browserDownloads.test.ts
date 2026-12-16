import {
    fileQuant,
    isPreferredFile,
    isModelTooLarge,
    startBrowserDownload,
} from '../lib/downloads/browser'
import { startDownload } from '../lib/downloads/manager'
import { downloadModel } from '../lib/downloads/models'
import { useDownloadStore } from '../lib/downloads/store'
import { FileOperations } from '../lib/utils/file'

jest.mock('expo-crypto', () => ({ randomUUID: () => 'unique' }))
jest.mock('../lib/constants/directories', () => ({ AppDirectory: { ModelPath: '/models/' } }))
jest.mock('../lib/downloads/manager', () => ({ startDownload: jest.fn() }))
jest.mock('../lib/downloads/models', () => ({ downloadModel: jest.fn() }))
jest.mock('../lib/downloads/store', () => ({ useDownloadStore: { getState: jest.fn() } }))
jest.mock('../lib/utils/file', () => ({ FileOperations: { fileExists: jest.fn() } }))
const file = { name: 'quants/model-Q4_K_M.gguf', sizeBytes: 123, revision: 'commit' }
beforeEach(() => {
    jest.clearAllMocks()
    jest.mocked(useDownloadStore.getState).mockReturnValue({ downloads: [] } as never)
    jest.mocked(FileOperations.fileExists).mockReturnValue(false)
})
test('filename hints distinguish preferred quants from sidecars and longer quant names', () => {
    expect(fileQuant('folder/model-Q4_K_M.gguf')).toBe('Q4_K_M')
    expect(fileQuant('model-Q4_0_4_4.gguf')).toBe('Q4_0_4_4')
    expect(isPreferredFile(file)).toBe(true)
    expect(isPreferredFile({ ...file, name: 'mtp-model-Q4_K_M.gguf' })).toBe(false)
    expect(isModelTooLarge(61, 100)).toBe(true)
    expect(isModelTooLarge(60, 100)).toBe(false)
    expect(isModelTooLarge(100, 0)).toBe(false)
})
test('new downloads use the pinned revision and avoid existing model files', () => {
    jest.mocked(FileOperations.fileExists).mockReturnValue(true)
    startBrowserDownload('author/repo', file)
    expect(downloadModel).toHaveBeenCalledWith(
        'https://huggingface.co/author/repo/resolve/commit/quants/model-Q4_K_M.gguf',
        'model-Q4_K_M-unique.gguf'
    )
})
test('an existing URL resumes its original destination and split files never start', () => {
    const url = 'https://huggingface.co/author/repo/resolve/commit/quants/model-Q4_K_M.gguf'
    jest.mocked(useDownloadStore.getState).mockReturnValue({
        downloads: [{ url, name: 'Previous', destination: '/models/previous.gguf' }],
    } as never)
    startBrowserDownload('author/repo', file)
    expect(startDownload).toHaveBeenCalledWith({
        url,
        name: 'Previous',
        destination: '/models/previous.gguf',
    })
    startBrowserDownload('author/repo', { ...file, name: 'model-00001-of-00002.gguf' })
    expect(startDownload).toHaveBeenCalledTimes(1)
    expect(downloadModel).not.toHaveBeenCalled()
})
