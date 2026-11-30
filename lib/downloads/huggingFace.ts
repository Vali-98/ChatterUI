export type BrowserRepository = {
    id: string
    downloads: number
    likes: number
}

export type BrowserFile = {
    name: string
    sizeBytes: number
    revision: string
}

type Page<T> = { items: T[]; next?: string }

async function getPage<T>(url: string, signal: AbortSignal): Promise<Page<T>> {
    const response = await fetch(url, { signal })
    if (!response.ok) throw new Error(`Hugging Face: ${response.status}`)
    const items: T[] = await response.json()
    const next = response.headers.get('link')?.match(/<([^>]+)>;\s*rel="next"/)?.[1]
    return { items, next }
}

export function searchRepositories(search: string) {
    const params = new URLSearchParams({
        filter: 'gguf',
        search,
        sort: 'downloads',
        direction: '-1',
        limit: '30',
    })
    return `https://huggingface.co/api/models?${params}`
}

export function repositoryFiles(id: string) {
    return `https://huggingface.co/api/models/${id.split('/').map(encodeURIComponent).join('/')}/tree/main?recursive=true&limit=100`
}

export async function fetchRepositories(url: string, signal: AbortSignal) {
    return getPage<BrowserRepository>(url, signal)
}

export async function fetchFiles(url: string, signal: AbortSignal): Promise<Page<BrowserFile>> {
    // Resolve the branch once; file sizes and downloads must refer to the same commit.
    if (url.includes('/tree/main?')) {
        const response = await fetch(url.split('/tree/')[0] + '/revision/main', { signal })
        if (!response.ok) throw new Error(`Hugging Face: ${response.status}`)
        const info: { sha: string } = await response.json()
        url = url.replace('/tree/main?', `/tree/${info.sha}?`)
    }
    const revision = url.split('/tree/')[1].split('/')[0].split('?')[0]
    const page = await getPage<{ type: string; path: string; size: number }>(url, signal)
    return {
        items: page.items
            .filter((item) => item.type === 'file' && item.path.toLowerCase().endsWith('.gguf'))
            .map((item) => ({ name: item.path, sizeBytes: item.size, revision })),
        next: page.next,
    }
}

export function fileDownloadUrl(repository: string, file: BrowserFile) {
    const repo = repository.split('/').map(encodeURIComponent).join('/')
    const path = file.name.split('/').map(encodeURIComponent).join('/')
    return `https://huggingface.co/${repo}/resolve/${encodeURIComponent(file.revision)}/${path}`
}

export const isSplitFile = (name: string) => /-\d{5}-of-\d{5}\.gguf$/i.test(name)
