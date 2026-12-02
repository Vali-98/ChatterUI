import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native'

import IconButton from '@components/buttons/IconButton'
import DropdownSheet from '@components/input/DropdownSheet'
import Alert from '@components/views/Alert'
import { useBottomSheetRef } from '@components/views/BottomSheet'
import ContextMenu from '@components/views/ContextMenu'
import InputSheet from '@components/views/InputSheet'
import ListCard, { ListCardSection } from '@components/views/ListCard'
import { ModelDataType } from '@db/schema'
import { fileSidecar, GGMLNameMap } from '@lib/engine/Local'
import { Model, ModelListQueryType } from '@lib/engine/Local/Model'
import { useLocalPreferences } from '@lib/engine/Local/preferences'
import { localRuntime, useLocalRuntime } from '@lib/engine/Local/runtime'
import { Logger } from '@lib/state/Logger'
import { Theme } from '@lib/theme/ThemeManager'
import { readableFileSize } from '@lib/utils/File'

import ModelSpeculation from './ModelSpeculation'

type ModelItemProps = {
    item: ModelListQueryType
    modelLoading: boolean
    mmprojList: ModelDataType[]
    draftModels: ModelListQueryType[]
    modelImporting: boolean
}

const ModelItem: React.FC<ModelItemProps> = ({
    item,
    modelImporting,
    modelLoading,
    mmprojList,
    draftModels,
}) => {
    const { t } = useTranslation()
    const styles = useStyles()
    const { color } = Theme.useTheme()
    const [showMMPROJSelector, setShowMMPROJSelector] = useState(false)
    const [showInfo, setShowInfo] = useState(false)
    const modelId = useLocalRuntime((state) => state.session?.model.id)
    const draftId = useLocalRuntime((state) => state.session?.draft?.id)
    const mmprojId = useLocalRuntime((state) => state.session?.projector?.id)
    const editInputRef = useBottomSheetRef()
    //@ts-ignore
    const quant: string = item.quantization && GGMLNameMap[item.quantization]
    const isInvalid = Model.isInitialEntry(item)
    const handleDeleteModel = () => {
        Alert.alert({
            title: t('model.alert.deletemodel.title'),
            description:
                t('model.alert.deletemodel.description', { name: item.name }) +
                (!isInvalid
                    ? !item.file_path.startsWith('content')
                        ? t('model.alert.deletemodel.internal', {
                              size: readableFileSize(item.file_size),
                          })
                        : t('model.alert.deletemodel.external')
                    : ''),
            buttons: [
                { label: t('common.actions.cancel') },
                {
                    label: t('model.alert.deletemodel.title'),
                    onPress: async () => {
                        if (modelId === item.id) {
                            await localRuntime.unload()
                        }
                        await Model.deleteModelById(item.id)
                    },
                    type: 'warning',
                },
            ],
        })
    }

    const handleUnlinkMMPROJ = async () => {
        if (item.mmprojLink) return await Model.removeMMPROJLink(item)
        setShowMMPROJSelector(!showMMPROJSelector)
    }

    const isMMPROJ = item.model_type === 'projector' || Model.isMMPROJ(item.architecture)
    const isMTPHead = item.model_type === 'mtp_head' || fileSidecar(item.file) === 'mtp'
    const isLoaded = isMMPROJ ? mmprojId === item.id : modelId === item.id || draftId === item.id

    const handleLoadModel = async () => {
        try {
            await localRuntime.load(item, useLocalPreferences.getState().config)
        } catch (error) {
            Logger.errorToast(t('model.speculation.loadFailed'), error)
        }
    }

    const disable =
        modelLoading ||
        isInvalid ||
        modelImporting ||
        (item.speculation_enabled && item.model_type === 'main' && !item.draftLink) ||
        (isMMPROJ ? !modelId || isLoaded : modelId !== undefined)
    const disableEdit = isLoaded || modelLoading || isInvalid
    const disableDelete = isLoaded || modelLoading

    const tags = [
        ...(item.model_type === 'main_with_nextn' ? [t('model.speculation.builtin')] : []),
        item.params === 'N/A' ? t('model.item.noparamsize') : item.params,
        quant,
        item.architecture,
    ]
    const location = item.file_path.startsWith('content')
        ? t('common.labels.external')
        : t('common.labels.internal')

    const mmprojName =
        mmprojList.filter((e) => e.id === item.mmprojLink?.mmproj_id)?.[0]?.name ?? undefined

    return (
        <ListCard style={{ paddingHorizontal: 24, flexDirection: 'column' }} active={isLoaded}>
            <InputSheet
                ref={editInputRef}
                onConfirm={async (name) => {
                    await Model.updateName(name, item.id)
                }}
                title={t('model.item.rename')}
                defaultValue={item.name}
            />

            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <ListCardSection style={{ flex: 1 }}>
                    <TouchableOpacity
                        onPress={() => setShowInfo(!showInfo)}
                        style={{ paddingVertical: 18 }}>
                        <Text style={styles.title}>{item.name}</Text>

                        {(isMMPROJ || isMTPHead) && (
                            <Text style={[styles.subtitle, { fontSize: 12 }]}>
                                {isMMPROJ ? t('model.mmproj') : t('model.speculation.head')}
                            </Text>
                        )}
                        {showInfo && !isInvalid && (
                            <View style={styles.tagContainer}>
                                {tags.map((tag, i) => (
                                    <Text key={i} style={styles.tag} numberOfLines={1}>
                                        {tag}
                                    </Text>
                                ))}
                            </View>
                        )}
                        {showInfo && !isInvalid && (
                            <>
                                {isInvalid && (
                                    <View style={styles.tagContainer}>
                                        <Text style={styles.tag}>{t('model.item.invalid')}</Text>
                                    </View>
                                )}

                                {!isMMPROJ && (
                                    <Text style={styles.subtitle}>
                                        {t('model.item.contextlength')}: {item.context_length}
                                    </Text>
                                )}

                                <Text style={styles.subtitle}>
                                    {t('model.item.file')}: {item.file.replace('.gguf', '')} (
                                    {readableFileSize(item.file_size)}, {location})
                                </Text>
                            </>
                        )}

                        {mmprojName && (
                            <Text style={styles.subtitle}>
                                {t('model.mmproj')}: {mmprojName}
                            </Text>
                        )}
                    </TouchableOpacity>
                </ListCardSection>

                <ListCardSection style={styles.buttonContainer}>
                    <ContextMenu disabled={disableEdit}>
                        <ContextMenu.Trigger
                            icon="edit"
                            iconStyle={{ color: disableEdit ? color.text._700 : color.text._400 }}
                            iconSize={22}
                        />
                        <ContextMenu.Body>
                            {!(
                                isMMPROJ ||
                                isMTPHead ||
                                !!item.mmprojLink ||
                                mmprojList.length === 0
                            ) && (
                                <DropdownSheet
                                    keyExtractor={(item) => item.id}
                                    modalTitle={t('model.selectmmproj')}
                                    contentContainerStyle={{ paddingBottom: 16 }}
                                    style={{
                                        backgroundColor: color.neutral._200,
                                        paddingVertical: 10,
                                    }}
                                    containerStyle={{ marginTop: 8 }}
                                    placeholder={t('model.linkmmproj')}
                                    data={mmprojList}
                                    selected={
                                        mmprojList.filter(
                                            (e) => e.id === item.mmprojLink?.mmproj_id
                                        )?.[0] ?? undefined
                                    }
                                    labelExtractor={(item) => item.name}
                                    onChangeValue={async (value) => {
                                        try {
                                            if (item.mmprojLink) await Model.removeMMPROJLink(item)
                                            await Model.createMMPROJLink(item, value)
                                        } catch (e) {
                                            Logger.errorToast(t('model.toast.failedtolink'), e)
                                        }
                                    }}
                                    icon={'link'}
                                    iconPosition="left"
                                    iconSize={16}
                                />
                            )}
                            <ContextMenu.Button
                                hidden={isMMPROJ || isMTPHead || !item.mmprojLink}
                                label={t('model.unlinkmmproj')}
                                onPress={() => {
                                    handleUnlinkMMPROJ()
                                }}
                                icon="disconnect"
                            />
                            <ContextMenu.Button
                                hidden={disableEdit}
                                label={t('common.actions.rename')}
                                onPress={() => {
                                    editInputRef.current?.open()
                                }}
                                icon="edit"
                            />
                            <ContextMenu.Button
                                hidden={disableDelete}
                                label={t('common.actions.delete')}
                                onPress={() => {
                                    handleDeleteModel()
                                }}
                                variant="warning"
                                icon="delete"
                            />
                        </ContextMenu.Body>
                    </ContextMenu>

                    {!isMMPROJ && !isMTPHead && modelId === undefined && (
                        <IconButton
                            disabled={disable}
                            onPress={handleLoadModel}
                            iconName="play-circle"
                            iconSize={24}
                            level="primary"
                        />
                    )}
                </ListCardSection>
            </View>
            {showInfo && !isInvalid && !isMMPROJ && !isMTPHead && (
                <ModelSpeculation
                    item={item}
                    models={draftModels}
                    disabled={disableEdit || modelImporting}
                />
            )}
        </ListCard>
    )
}

export default ModelItem

const useStyles = () => {
    const { color, spacing, borderRadius, fontSize } = Theme.useTheme()

    return StyleSheet.create({
        modelContainer: {
            borderRadius: spacing.l,
            paddingVertical: spacing.l,
            paddingHorizontal: spacing.xl2,
            backgroundColor: color.neutral._200,
            minHeight: 64,
            columnGap: 12,
            alignItems: 'center',
            marginBottom: spacing.l,
            flexDirection: 'row',
            justifyContent: 'space-between',
        },

        tagContainer: {
            columnGap: 2,
            rowGap: 2,
            paddingTop: spacing.m,
            paddingBottom: spacing.m,
            flexDirection: 'row',
            justifyContent: 'flex-start',
            flexWrap: 'wrap',
        },

        tag: {
            borderRadius: borderRadius.m,
            borderColor: color.primary._300,
            borderWidth: 1,
            paddingHorizontal: spacing.m,
            paddingVertical: spacing.s,
            color: color.text._300,
            textTransform: 'capitalize',
        },
        title: {
            fontSize: fontSize.l,
            color: color.text._100,
        },

        subtitle: {
            color: color.text._400,
        },

        buttonContainer: {
            flexDirection: 'row',
            alignItems: 'center',
            columnGap: spacing.xl2,
        },
    })
}
