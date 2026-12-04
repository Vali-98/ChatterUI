import { copyFileSAF, persistContentPermission } from '@vali98/react-native-fs'
import { and, eq, inArray, isNull, notInArray, or } from 'drizzle-orm'
import { getDocumentAsync } from 'expo-document-picker'
import { t } from 'i18next'
import { Platform } from 'react-native'

import { db } from '@db/db'
import { model_data, model_mmproj_links, model_draft_links, ModelDataType } from '@db/schema'
import { CharacterLinks } from '@lib/state/characters/links'
import { Logger } from '@lib/state/Logger'
import {
    AppDirectory,
    copyFile,
    deleteFile,
    fileExists,
    fileInfo,
    listFiles,
    readableFileSize,
    readFileMagic,
} from '@lib/utils/File'

import { GGMLNameMap, GGMLType } from './GGML'
import { modelCapabilities, readModelMetadata } from './metadata'
import { assertModelEditable } from './state'

export type ModelData = Omit<
    ModelDataType,
    | 'id'
    | 'create_date'
    | 'last_modified'
    | 'last_loaded_at'
    | 'model_type'
    | 'tokenizer_model'
    | 'speculation_enabled'
    | 'draft_tokens'
>
export type ModelListQueryType = Awaited<ReturnType<typeof Model.getModelListQuery>>[0]

const mmprojArchs = ['clip', 'llava']

export namespace Model {
    export const getModelList = async () => {
        return listFiles(AppDirectory.ModelPath)
    }

    export const deleteModelById = async (id: number) => {
        assertModelEditable(id)
        const modelInfo = await db.query.model_data.findFirst({ where: eq(model_data.id, id) })
        if (!modelInfo) return
        // some models may be external
        if (modelInfo.file_path.startsWith(AppDirectory.ModelPath))
            await deleteModelFile(modelInfo.file)
        await db
            .update(model_data)
            .set({ speculation_enabled: false })
            .where(
                inArray(
                    model_data.id,
                    db
                        .select({ id: model_draft_links.model_id })
                        .from(model_draft_links)
                        .where(eq(model_draft_links.draft_id, id))
                )
            )
        await db.delete(model_data).where(eq(model_data.id, id))
        await CharacterLinks.db.delete.linksByTarget({ type: 'model_id', value: id })
    }

    export const isMMPROJ = (arch: string) => {
        return mmprojArchs.includes(arch)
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
                success = await copyFile({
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

    export const getModel = async (modelId: number) => {
        const result = await db.query.model_data.findFirst({ where: eq(model_data.id, modelId) })
        return result
    }

    export const getModelWithMMProj = async (modelId: number) => {
        const result = await db.query.model_data.findFirst({
            where: eq(model_data.id, modelId),
            with: { mmprojLink: true, draftLink: true },
        })
        return result
    }

    export const getModelExists = (path: string) => {
        return fileExists(path)
    }

    export const verifyModelList = async () => {
        let modelList = await db.query.model_data.findMany()
        const fileList = await getModelList()

        // cull missing models
        if (Platform.OS === 'android')
            // cull not required on iOS
            modelList.forEach(async (item) => {
                if (item.name === '' || !getModelExists(item.file_path)) {
                    Logger.warnToast(t('model.toast.modelMissingEntryDeleted', { name: item.name }))
                    await db.delete(model_data).where(eq(model_data.id, item.id))
                }
            })

        // refresh as some may have been deleted
        modelList = await db.query.model_data.findMany()

        // create data as migration step
        fileList.forEach(async (item) => {
            if (modelList.some((model_data) => model_data.file === item) || !item) return
            Logger.info(`Creating Model Data for: ${item}`)
            await createModelData(item)
        })
    }

    export const createModelData = async (filename: string, deleteOnFailure: boolean = false) => {
        return setModelDataInternal(
            filename,
            `${AppDirectory.ModelPath}${filename}`,
            deleteOnFailure
        )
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

    export const getModelListQuery = (options: { includeMTPHeads?: boolean } = {}) => {
        return db.query.model_data.findMany({
            where: and(
                notInArray(model_data.architecture, mmprojArchs),
                or(
                    isNull(model_data.model_type),
                    inArray(
                        model_data.model_type,
                        options.includeMTPHeads
                            ? ['main', 'main_with_nextn', 'mtp_head']
                            : ['main', 'main_with_nextn']
                    )
                )
            ),
            with: {
                mmprojLink: true,
                draftLink: true,
            },
        })
    }

    export const getMMPROJListQuery = () => {
        return db.query.model_data.findMany({
            where: or(
                eq(model_data.model_type, 'projector'),
                inArray(model_data.architecture, mmprojArchs)
            ),
            with: {
                mmprojLink: true,
                draftLink: true,
            },
        })
    }

    export const getMMPROJLinks = () => {
        return db.query.model_mmproj_links.findMany()
    }

    export const createMMPROJLink = async (
        model: ModelListQueryType,
        mmproj: Pick<ModelDataType, 'id'>
    ) => {
        await db.insert(model_mmproj_links).values({ model_id: model.id, mmproj_id: mmproj.id })
    }

    export const removeMMPROJLink = async (model: ModelListQueryType) => {
        await db.delete(model_mmproj_links).where(eq(model_mmproj_links.model_id, model.id))
    }

    export const updateName = async (name: string, id: number) => {
        assertModelEditable(id)
        await db.update(model_data).set({ name: name }).where(eq(model_data.id, id))
    }

    export const isInitialEntry = (data: ModelListQueryType) => {
        const initial: ModelData = {
            file: '',
            file_path: '',
            context_length: 0,
            name: 'N/A',
            file_size: 0,
            params: 'N/A',
            quantization: '-1',
            architecture: 'N/A',
        }

        for (const key in initial) {
            if (key === 'file' || key === 'file_path') continue
            const initialV = initial[key as keyof ModelData]
            const dataV = data[key as keyof ModelListQueryType]
            if (initialV !== dataV) return false
        }
        return true
    }

    const initialModelEntry = (filename: string, file_path: string) => ({
        context_length: 0,
        file: filename,
        file_path: file_path,
        name: 'N/A',
        file_size: 0,
        params: 'N/A',
        quantization: '-1',
        architecture: 'N/A',
    })

    const setModelDataInternal = async (
        filename: string,
        file_path: string,
        deleteOnFailure: boolean
    ) => {
        try {
            const [{ id }] = await db
                .insert(model_data)
                .values(initialModelEntry(filename, file_path))
                .returning({ id: model_data.id })

            // This will load GGUF KV-pairs
            // refer to https://github.com/ggml-org/ggml/blob/master/docs/gguf.md#standardized-key-value-pairs
            const loadable_path = file_path

            const magicInfo = readFileMagic(loadable_path)

            Logger.info(t('model.magic', magicInfo))

            const modelInfo = await readModelMetadata(loadable_path)
            let fileSize = 0
            const fileResult = fileInfo(file_path)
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
            await db.update(model_data).set(modelDataEntry).where(eq(model_data.id, id))
            return true
        } catch (e) {
            Logger.errorToast(t('common.errors.failedToCreateData'), e)
            if (deleteOnFailure) deleteFile(file_path)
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
        return deleteFile(`${AppDirectory.ModelPath}${name}`)
    }
}
