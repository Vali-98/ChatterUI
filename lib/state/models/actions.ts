import { copyFileSAF, persistContentPermission } from '@vali98/react-native-fs'
import { getDocumentAsync } from 'expo-document-picker'
import { t } from 'i18next'
import { Platform } from 'react-native'

import { AppDirectory } from '@lib/constants/directories'
import { assertModelEditable } from '@lib/engine/local/state'
import { CharacterLinks } from '@lib/state/characters/links'
import { Logger } from '@lib/state/logger'
import { FileOperations, readableFileSize } from '@lib/utils/file'

import { db } from './db'
import { GGMLNameMap, GGMLType } from './ggml'
import { modelCapabilities, readModelMetadata } from './metadata'
import type { LocalModel, ModelData } from './types'

export const deleteModelById = async (id: number) => {
    assertModelEditable(id)
    const modelInfo = await db.query.model(id)
    if (!modelInfo) return
    if (modelInfo.file_path.startsWith(AppDirectory.ModelPath))
        await deleteModelFile(modelInfo.file)
    await db.update.disableDraftDependents(id)
    await db.delete.model(id)
    await CharacterLinks.db.delete.linksByTarget({ type: 'model_id', value: id })
}

const getModelList = async () => {
    return FileOperations.listFiles(AppDirectory.ModelPath)
}

export const importModel = async () => {
    return getDocumentAsync({
        copyToCacheDirectory: false,
    }).then(async (result) => {
        if (result.canceled) return
        const file = result.assets[0]
        const name = file.name
        const newdir = `${AppDirectory.ModelPath}${name}`
        Logger.infoToast(t('common.messages.importingFile'))
        let success = false

        if (file.uri.startsWith('content://') && Platform.OS === 'android') {
            await copyFileSAF(file.uri, newdir.replace('file://', ''))
                .then(() => {
                    success = true
                })
                .catch((e) => {
                    Logger.warnToast(t('common.errors.failedToCopy'))
                    Logger.warn(e)
                    success = false
                })
        } else {
            success = await FileOperations.copyFile({
                from: file.uri,
                to: newdir,
            })
        }

        if (!success) return

        // database routine here
        if (await createModelData(name, true))
            Logger.infoToast(t('model.toast.modelImportedSuccessfully'))
    })
}

export const linkModelExternal = async () => {
    return getDocumentAsync({
        copyToCacheDirectory: false,
    }).then(async (result) => {
        if (result.canceled) return
        const file = result.assets[0]
        Logger.infoToast(t('common.messages.importingFile'))
        if (!file) {
            Logger.errorToast(t('common.errors.fileInvalid'))
            return
        }

        if (await createModelDataExternal(file.uri, file.name)) {
            persistContentPermission(file.uri)
            Logger.infoToast(t('model.toast.modelImportedSuccessfully'))
        }
    })
}

export const verifyModelList = async () => {
    let modelList = await db.query.models()
    const fileList = await getModelList()

    // cull missing models
    if (Platform.OS === 'android')
        // cull not required on iOS
        modelList.forEach(async (item) => {
            if (item.name === '' || !FileOperations.fileExists(item.file_path)) {
                Logger.warnToast(t('model.toast.modelMissingEntryDeleted', { name: item.name }))
                await db.delete.model(item.id)
            }
        })

    // refresh as some may have been deleted
    modelList = await db.query.models()

    // create data as migration step
    fileList.forEach(async (item) => {
        if (modelList.some((model_data) => model_data.file === item) || !item) return
        Logger.info(`Creating Model Data for: ${item}`)
        await createModelData(item)
    })
}

export const createModelData = async (filename: string, deleteOnFailure: boolean = false) => {
    return setModelDataInternal(filename, `${AppDirectory.ModelPath}${filename}`, deleteOnFailure)
}

export const createModelDataExternal = async (
    newdir: string,
    filename: string,
    deleteOnFailure: boolean = false
) => {
    if (!filename) {
        Logger.errorToast(t('common.errors.filenameInvalidImportFailed'))
        return
    }
    return setModelDataInternal(filename, newdir, deleteOnFailure)
}

export const updateName = async (name: string, id: number) => {
    assertModelEditable(id)
    await db.update.fields(id, { name })
}

const setModelDataInternal = async (
    filename: string,
    file_path: string,
    deleteOnFailure: boolean
) => {
    try {
        const [{ id }] = await db.create.model(filename, file_path)

        // This will load GGUF KV-pairs
        // refer to https://github.com/ggml-org/ggml/blob/master/docs/gguf.md#standardized-key-value-pairs
        const loadable_path = file_path

        const magicInfo = FileOperations.readFileMagic(loadable_path)

        Logger.info(t('model.magic', magicInfo))

        const modelInfo = await readModelMetadata(loadable_path)
        let fileSize = 0
        const fileResult = FileOperations.fileInfo(file_path)
        if (fileResult.exists) {
            fileSize = fileResult.size ?? 0
        }
        const modelType = String(modelInfo?.['general.architecture'] ?? '')
        const modelDataEntry = {
            ...modelCapabilities(modelInfo, filename),
            context_length: Number(modelInfo?.[modelType + '.context_length'] ?? 0),
            file: filename,
            file_path: file_path,
            name: String(modelInfo?.['general.name'] ?? 'N/A'),
            file_size: fileSize,
            params: String(modelInfo?.['general.size_label'] ?? filename ?? 'N/A'),
            quantization: String(modelInfo?.['general.file_type'] ?? '-1'),
            architecture: modelType ?? 'N/A',
        }
        Logger.info(`New Model Data:\n${modelDataText(modelDataEntry)}`)
        await db.update.fields(id, modelDataEntry)
        return true
    } catch (e) {
        Logger.errorToast(t('common.errors.failedToCreateData'), e)
        if (deleteOnFailure) FileOperations.deleteFile(file_path)
        return false
    }
}

const modelDataText = (data: ModelData) => {
    const quantValue = parseInt(data.quantization) as GGMLType
    const quantType = GGMLNameMap[quantValue]
    return `Context length: ${data.context_length ?? 'N/A'}\nFile: ${data.file}\nName: ${data.name ?? 'N/A'}\nSize: ${(data.file_size && readableFileSize(data.file_size)) ?? 'N/A'}\nParams: ${data.params ?? 'N/A'}\nQuantization: ${quantType ?? 'N/A'}\nArchitecture: ${data.architecture ?? 'N/A'}`
}

const modelExists = async (modelName: string) => {
    return (await getModelList()).includes(modelName)
}

const deleteModelFile = async (name: string) => {
    if (!(await modelExists(name))) return
    return FileOperations.deleteFile(`${AppDirectory.ModelPath}${name}`)
}

export async function refreshModelCapabilities(id: number) {
    const model = await db.query.model(id)
    if (!model) throw new Error('The model no longer exists')
    if (model.model_type !== null) return model
    const info = await readModelMetadata(model.file_path)
    await db.update.capabilities(id, modelCapabilities(info, model.file))
    return (await db.query.model(id))!
}

export async function setSpeculation(
    id: number,
    changes: { speculation_enabled?: boolean; draft_tokens?: number }
) {
    assertModelEditable(id)
    await db.update.fields(id, changes)
}

export async function linkDraftModel(id: number, draftId: number) {
    assertModelEditable(id)
    const [target, draft] = await Promise.all([
        refreshModelCapabilities(id),
        refreshModelCapabilities(draftId),
    ])
    if (target.model_type !== 'main')
        throw new Error('This model does not use an external draft link')
    await validateDraftPair(target, draft)
    assertModelEditable(id)
    await db.create.draftLink(id, draftId)
}

export async function unlinkDraftModel(id: number) {
    assertModelEditable(id)
    db.delete.draftLink(id)
}

export async function validateDraftPair(target: LocalModel, draft: LocalModel) {
    if (target.id === draft.id || draft.model_type === 'projector')
        throw new Error('Choose a separate language model or MTP head as the draft')
    if (
        target.tokenizer_model &&
        draft.tokenizer_model &&
        target.tokenizer_model !== draft.tokenizer_model
    )
        throw new Error('The draft and target tokenizer types differ')
    if (draft.model_type === 'mtp_head') {
        // The native MTP path asserts on a width mismatch, so reject before native allocation.
        const [targetInfo, draftInfo] = await Promise.all([
            readModelMetadata(target.file_path),
            readModelMetadata(draft.file_path),
        ])
        const width = (info: Record<string, unknown>, arch: string) =>
            Number(info[`${arch}.embedding_length_out`] ?? info[`${arch}.embedding_length`])
        const targetWidth = width(targetInfo, target.architecture)
        const draftWidth = width(draftInfo, draft.architecture)
        if (
            target.architecture !== draft.architecture ||
            !(targetWidth > 0) ||
            targetWidth !== draftWidth
        )
            throw new Error(
                'The MTP head architecture or embedding width does not match the target'
            )
    }
}
