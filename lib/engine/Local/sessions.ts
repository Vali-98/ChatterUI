import { Directory } from 'expo-file-system'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'

import { Storage } from '@lib/constants/storageKeys'
import { createMMKVStorage } from '@lib/storage/MMKV'
import { AppDirectory, deleteFile, fileExists, fileInfo } from '@lib/utils/File'

import { tokenizeLocal, type LocalSession } from './runtime'

export const sessionFile = `${AppDirectory.SessionPath}llama-session.bin`
export type CacheMatch = {
    match: boolean
    matchLength: number
    inputLength: number
    cachedLength: number
}

export const useLocalSessionState = create<{
    restoredContext?: LocalSession['context']
    tokens: number[]
}>()(
    persist(() => ({ tokens: [] as number[] }), {
        name: Storage.KV,
        storage: createMMKVStorage(),
        version: 2,
        migrate: (persisted: unknown) => ({
            tokens: (persisted as { kvCacheTokens?: number[] }).kvCacheTokens ?? [],
        }),
        partialize: ({ tokens }) => ({ tokens }),
    })
)

// Preserve the current comparison policy for this reorganization. This is an advisory check,
// not native cache validation, and still compares the shorter sequence against the longer one.
export function compareSessionTokens(cached: number[], input: number[]): CacheMatch {
    const [shorter, longer] = cached.length <= input.length ? [cached, input] : [input, cached]
    let matched = 0
    shorter.forEach((token, index) => {
        if (token === longer[index]) matched++
    })
    return {
        match: matched === shorter.length,
        matchLength: matched,
        inputLength: input.length,
        cachedLength: cached.length,
    }
}

export async function restoreLocalSession(
    session: LocalSession,
    prompt: string,
    media: string[],
    options: {
        signal: AbortSignal
        warnOnMismatch: boolean
        confirmMismatch: (match: CacheMatch, signal: AbortSignal) => Promise<boolean>
    }
): Promise<boolean> {
    if (
        useLocalSessionState.getState().restoredContext === session.context ||
        !fileExists(sessionFile)
    )
        return true
    options.signal.throwIfAborted()
    if (options.warnOnMismatch) {
        const { tokens } = await tokenizeLocal(session, prompt, media)
        options.signal.throwIfAborted()
        const match = compareSessionTokens(useLocalSessionState.getState().tokens, tokens)
        if (!match.match && !(await options.confirmMismatch(match, options.signal))) return false
    }
    options.signal.throwIfAborted()
    await session.context.loadSession(sessionFile.replace(/^file:\/\//, ''))
    useLocalSessionState.setState({ restoredContext: session.context })
    return true
}

export async function saveLocalSession(session: LocalSession, prompt: string, media: string[]) {
    const { tokens } = await tokenizeLocal(session, prompt, media)
    new Directory(AppDirectory.SessionPath).create({ intermediates: true, idempotent: true })
    const saved = await session.context.saveSession(sessionFile.replace(/^file:\/\//, ''))
    if (saved < 0) throw new Error('Failed to save the local session')
    // Publish metadata only after the native save succeeds.
    useLocalSessionState.setState({ tokens })
}

export function deleteLocalSession() {
    deleteFile(sessionFile)
    if (fileExists(`${sessionFile}.meta`)) deleteFile(`${sessionFile}.meta`)
    useLocalSessionState.setState({ tokens: [], restoredContext: undefined })
}

export const localSessionSize = () => fileInfo(sessionFile).size ?? 0
