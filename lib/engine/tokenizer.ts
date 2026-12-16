import { initLlama, LlamaContext } from 'cui-llama.rn'
import { Asset } from 'expo-asset'
import { useCallback } from 'react'
import { create } from 'zustand'

import { AppDirectory, tokenizerFilename } from '@lib/constants/directories'
import { useAppModeStore } from '@lib/state/appMode'
import { Logger } from '@lib/state/logger'
import { FileOperations } from '@lib/utils/file'

import { countLocalTokens, useLocalRuntime } from './local/runtime'

type TokenizerState = {
    model?: LlamaContext
    tokenize: (text: string) => Promise<number[]>
    getTokenCount: (text: string, image_urls?: string[]) => Promise<number>
    loadModel: () => Promise<void>
}

const tokenizerModelDir = `${AppDirectory.Assets}${tokenizerFilename}`

export namespace Tokenizer {
    export const useTokenizerState = create<TokenizerState>()((set, get) => ({
        model: undefined,
        tokenize: async (text: string) => {
            return (await get()?.model?.tokenize(text))?.tokens ?? []
        },
        // name this for trace stack
        getTokenCount: async function getTokenCount(text: string, image_urls: string[] = []) {
            const model = get().model
            if (!model) {
                Logger.warn('Tokenizer not loaded')
                return 0
            }
            return (await model.tokenize(text)).tokens.length + image_urls.length * 512
        },
        loadModel: async () => {
            if (get().model) return
            try {
                await importModelFromRes()
                Logger.info('Loading Tokenizer')
                const context = await initLlama({
                    model: tokenizerModelDir,
                    vocab_only: true,
                    n_gpu_layers: 0,
                    devices: ['CPU'],
                })
                Logger.info('Tokenizer Loaded')
                set({ model: context })
            } catch (e) {
                Logger.error('Failed to load tokenizer: ' + e)
            }
        },
    }))

    const importModelFromRes = async () => {
        if (FileOperations.fileExists(tokenizerModelDir)) return
        Logger.info('Importing Tokenizer')
        const [asset] = await Asset.loadAsync(require('../../assets/models/llama3tokenizer.gguf'))
        await asset.downloadAsync()
        if (!asset.localUri) throw new Error('Failed to import asset')
        const copied = await FileOperations.copyFile({
            from: asset.localUri,
            to: tokenizerModelDir,
        })
        if (!copied) throw new Error('Failed to copy tokenizer asset')
    }

    export const getTokenizer = () => {
        return useAppModeStore.getState().appMode === 'local'
            ? localTokenCount
            : Tokenizer.useTokenizerState.getState().getTokenCount
    }

    export const useTokenizer = () => {
        const defaultTokenizer = useTokenizerState((state) => state.getTokenCount)
        const session = useLocalRuntime((state) => state.session)
        const llamaTokenizer = useCallback(
            async (text: string, media: string[] = []) =>
                session ? countLocalTokens(session, text, media) : 0,
            [session]
        )
        const appMode = useAppModeStore((state) => state.appMode)
        return appMode === 'local' ? llamaTokenizer : defaultTokenizer
    }
}

async function localTokenCount(text: string, media: string[] = []) {
    const session = useLocalRuntime.getState().session
    return session ? countLocalTokens(session, text, media) : 0
}
