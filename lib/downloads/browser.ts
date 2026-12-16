import { randomUUID } from 'expo-crypto'

import { AppDirectory } from '@lib/constants/directories'
import { GGMLNameMap, GGMLType, fileSidecar } from '@lib/state/models/ggml'
import { FileOperations } from '@lib/utils/file'

import { fileDownloadUrl, isSplitFile, type BrowserFile } from './huggingFace'
import { startDownload } from './manager'
import { downloadModel } from './models'
import { useDownloadStore } from './store'

const quantNames = Object.entries(GGMLNameMap)
    .filter(([type]) => ![GGMLType.UNKNOWN, GGMLType.LLAMA_FTYPE_GUESSED].includes(Number(type)))
    .map(([, name]) => name)
    .sort((a, b) => b.length - a.length)
const quantPattern = new RegExp(`(?:^|[._-])(${quantNames.join('|')})(?=[._-]|$)`, 'i')
export const fileQuant = (name: string) =>
    name.split('/').pop()?.match(quantPattern)?.[1].toUpperCase()

export const isPreferredFile = (file: BrowserFile) =>
    !fileSidecar(file.name) &&
    [
        GGMLNameMap[GGMLType.LLAMA_FTYPE_MOSTLY_Q4_0],
        GGMLNameMap[GGMLType.LLAMA_FTYPE_MOSTLY_Q4_K_M],
    ].includes(fileQuant(file.name) ?? '')

export const isModelTooLarge = (bytes: number, memory: number) => memory > 0 && bytes > memory * 0.6

export const startBrowserDownload = (repository: string, file: BrowserFile) => {
    if (isSplitFile(file.name)) return
    const url = fileDownloadUrl(repository, file)
    const downloads = useDownloadStore.getState().downloads
    const existing = downloads.find((item) => item.url === url)
    if (existing)
        return startDownload({ name: existing.name, url, destination: existing.destination })
    let filename = file.name.split('/').pop()!
    const destination = AppDirectory.ModelPath + encodeURIComponent(filename)
    if (
        FileOperations.fileExists(destination) ||
        downloads.some((item) => item.destination === destination)
    )
        filename = `${filename.slice(0, -5)}-${randomUUID()}.gguf`
    return downloadModel(url, filename)
}
