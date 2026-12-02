import { closeFd, getContentFd } from '@vali98/react-native-fs'
import { loadLlamaModelInfo } from 'cui-llama.rn'

import { fileSidecar } from './GGML'

export async function readModelMetadata(uri: string): Promise<Record<string, unknown>> {
    const fd = uri.startsWith('content://') ? await getContentFd(uri) : undefined
    if (uri.startsWith('content://') && !fd) throw new Error('Could not open model metadata')
    try {
        return (await loadLlamaModelInfo(fd ?? uri)) as Record<string, unknown>
    } finally {
        if (fd) closeFd(fd)
    }
}

export function modelCapabilities(info: Record<string, unknown>, filename: string) {
    const architecture = String(info['general.architecture'] ?? '')
    const count = Number(info[`${architecture}.nextn_predict_layers`] ?? 0)
    const generalType = String(info['general.type'] ?? '').toLowerCase()
    const projector =
        generalType === 'mmproj' ||
        ['clip', 'llava'].includes(architecture) ||
        ['clip.projector_type', 'clip.vision.projector_type'].some((key) => info[key] !== undefined)
    const model_type = projector
        ? 'projector'
        : fileSidecar(filename) === 'mtp'
          ? 'mtp_head'
          : count > 0
            ? 'main_with_nextn'
            : 'main'
    return {
        model_type: model_type as 'main' | 'main_with_nextn' | 'projector' | 'mtp_head',
        tokenizer_model:
            typeof info['tokenizer.ggml.model'] === 'string' ? info['tokenizer.ggml.model'] : null,
    }
}
