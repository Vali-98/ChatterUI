import { fetchFiles, fileDownloadUrl } from '../lib/downloads/huggingFace'

const fetchMock = jest.fn()
const originalFetch = global.fetch
beforeEach(() => {
    global.fetch = fetchMock
    fetchMock.mockReset()
})
afterEach(() => {
    global.fetch = originalFetch
})

test('pins listed files and pagination to a revision and excludes non-GGUF entries', async () => {
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ sha: 'commit123' }) })
    fetchMock.mockResolvedValueOnce({
        ok: true,
        headers: {
            get: () =>
                '<https://huggingface.co/api/models/org/model/tree/commit123?cursor=next>; rel="next"',
        },
        json: async () => [
            { type: 'file', path: 'quant/model Q4_K_M.gguf', size: 123 },
            { type: 'file', path: 'README.md', size: 10 },
            { type: 'directory', path: 'other.gguf', size: 0 },
        ],
    })
    const page = await fetchFiles(
        'https://huggingface.co/api/models/org/model/tree/main?recursive=true',
        new AbortController().signal
    )
    expect(fetchMock.mock.calls[1][0]).toBe(
        'https://huggingface.co/api/models/org/model/tree/commit123?recursive=true'
    )
    expect(page.items).toEqual([
        { name: 'quant/model Q4_K_M.gguf', sizeBytes: 123, revision: 'commit123' },
    ])
    expect(page.next).toContain('/tree/commit123?cursor=next')
    expect(fileDownloadUrl('org/model', page.items[0])).toBe(
        'https://huggingface.co/org/model/resolve/commit123/quant/model%20Q4_K_M.gguf'
    )
})

test('access failures do not produce selectable files', async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, status: 403 })
    await expect(
        fetchFiles(
            'https://huggingface.co/api/models/org/model/tree/main?recursive=true',
            new AbortController().signal
        )
    ).rejects.toThrow('403')
})
