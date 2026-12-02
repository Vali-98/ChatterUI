import { closeFd, getContentFd } from '@vali98/react-native-fs'
import {
    initLlama,
    RNLLAMA_MTMD_DEFAULT_MEDIA_MARKER,
    type CompletionParams,
    type LlamaContext,
} from 'cui-llama.rn'
import { create } from 'zustand'

import { fileExists } from '@lib/utils/File'

import { checkGGMLDeprecated } from './GGML'
import { getLocalModel, recordModelLoaded, type LocalModel } from './models'
import type { LocalConfig } from './preferences'
import { isDeferredTaskRunning, useDeferredTaskState } from '../generation/deferredState'
import {
    runLocalModelOperation,
    startLocalModelActivity,
    useLocalModelResourceState,
} from '../generation/localResource'
import { isActiveGeneration, useGenerationState } from '../generation/state'

export type LocalOwner = { generationId?: number; taskId?: number }
export type LocalSession = {
    context: LlamaContext
    model: LocalModel
    projector?: LocalModel
    config: LocalConfig
}

// Reactive data only. Native operations are ordinary functions below.
export const useLocalRuntime = create<{ session?: LocalSession }>(() => ({}))
let modelFd: string | undefined
let projectorFd: string | undefined

function assertAccess(owner: LocalOwner) {
    const active = Object.values(useGenerationState.getState().generations).some(
        (item) =>
            item.mode === 'local' && isActiveGeneration(item) && item.id !== owner.generationId
    )
    const deferred = Object.values(useDeferredTaskState.getState().tasks).some(
        (item) => item.mode === 'local' && isDeferredTaskRunning(item) && item.id !== owner.taskId
    )
    if (active || deferred) throw new Error('The local model is in use by another task')
}

function requireSession(): LocalSession {
    const session = useLocalRuntime.getState().session
    if (!session) throw new Error('No local model is loaded')
    return session
}

async function nativePath(uri: string) {
    if (!uri.startsWith('content://')) return { path: uri, fd: undefined }
    const fd = await getContentFd(uri)
    if (!fd) throw new Error('Could not open the linked model file')
    return { path: fd, fd }
}

async function releaseSession() {
    const session = useLocalRuntime.getState().session
    if (!session) return
    startLocalModelActivity({ kind: 'unloading', name: session.model.name })
    if (session.projector) await session.context.releaseMultimodal()
    await session.context.release()
    if (projectorFd) closeFd(projectorFd)
    if (modelFd) closeFd(modelFd)
    projectorFd = modelFd = undefined
    useLocalRuntime.setState({ session: undefined })
}

async function load(model: LocalModel, config: LocalConfig, owner: LocalOwner = {}) {
    return runLocalModelOperation(async () => {
        assertAccess(owner)
        const current = useLocalRuntime.getState().session
        if (current?.model.id === model.id) return current
        if (checkGGMLDeprecated(Number(model.quantization)))
            throw new Error('This quantization is no longer supported')
        if (!fileExists(model.file_path)) throw new Error('The model file does not exist')
        const projector = model.mmprojLink
            ? await getLocalModel(model.mmprojLink.mmproj_id)
            : undefined
        if (model.mmprojLink && !projector) throw new Error('The linked projector no longer exists')
        assertAccess(owner)
        await releaseSession()
        startLocalModelActivity({ kind: 'loading', name: model.name, progress: 0 })
        const source = await nativePath(model.file_path)
        let context: LlamaContext | undefined
        let projectionFd: string | undefined
        try {
            context = await initLlama(
                {
                    model: source.path,
                    n_ctx: config.context_length,
                    n_threads: config.threads,
                    n_batch: config.batch,
                    ctx_shift: config.ctx_shift,
                    n_gpu_layers: config.gpu_layers,
                    devices: config.devices,
                    use_mlock: true,
                    use_mmap: true,
                },
                (progress) => {
                    useLocalModelResourceState.setState((state) =>
                        state.activity?.kind === 'loading'
                            ? { activity: { ...state.activity, progress } }
                            : state
                    )
                }
            )
            if (projector) {
                startLocalModelActivity({ kind: 'projector', name: projector.name })
                const source = await nativePath(projector.file_path)
                projectionFd = source.fd
                await context.initMultimodal({ path: source.path, use_gpu: true })
                if (!(await context.isMultimodalEnabled()))
                    throw new Error('The projector did not initialize')
            }
            await recordModelLoaded(model.id)
            const session = { context, model, projector, config }
            modelFd = source.fd
            projectorFd = projectionFd
            useLocalRuntime.setState({ session })
            return session
        } catch (error) {
            try {
                await context?.release()
            } finally {
                if (projectionFd) closeFd(projectionFd)
                if (source.fd) closeFd(source.fd)
            }
            throw error
        }
    })
}

// For context allocation estimates: add a marker for every supplied attachment.
export async function countLocalTokens(session: LocalSession, text: string, media: string[] = []) {
    const paths = session.projector ? media : []
    const result = await tokenizeLocal(
        session,
        text + paths.map(() => RNLLAMA_MTMD_DEFAULT_MEDIA_MARKER).join(''),
        paths
    )
    return result.tokens.length
}

// For an already formatted native prompt: media markers are already present.
export function tokenizeLocal(session: LocalSession, prompt: string, media: string[] = []) {
    return session.context.tokenize(prompt, {
        media_paths: session.projector ? media.map((path) => path.replace(/^file:\/\//, '')) : [],
    })
}

async function complete(
    session: LocalSession,
    payload: CompletionParams,
    options: { owner: LocalOwner; signal: AbortSignal; onToken: (text: string) => void }
) {
    assertAccess(options.owner)
    if (requireSession() !== session) throw new Error('Local model changed before completion')
    options.signal.throwIfAborted()
    let stopping: Promise<void> | undefined
    const stop = () => {
        stopping = session.context.stopCompletion()
        void stopping.catch(() => {}) // Awaited below after native execution settles.
    }
    options.signal.addEventListener('abort', stop)
    try {
        return await session.context.completion(payload, (data) => {
            if (!options.signal.aborted) options.onToken(data.token)
        })
    } finally {
        options.signal.removeEventListener('abort', stop)
        await stopping
    }
}

export const localRuntime = {
    load,
    requireSession,
    complete,
    unload: (owner: LocalOwner = {}) =>
        runLocalModelOperation(async () => {
            assertAccess(owner)
            await releaseSession()
        }),
}
