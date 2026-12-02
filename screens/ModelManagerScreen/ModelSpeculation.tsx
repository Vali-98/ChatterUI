import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { View } from 'react-native'

import ThemedButton from '@components/buttons/ThemedButton'
import DropdownSheet from '@components/input/DropdownSheet'
import ThemedSlider from '@components/input/ThemedSlider'
import ThemedSwitchRow from '@components/input/ThemedSwitchRow'
import TText from '@components/text/TText'
import ThemedSpinner from '@components/views/ThemedSpinner'
import { fileSidecar } from '@lib/engine/Local/GGML'
import { Model, type ModelListQueryType } from '@lib/engine/Local/Model'
import {
    linkDraftModel,
    refreshModelCapabilities,
    setSpeculation,
    unlinkDraftModel,
} from '@lib/engine/Local/models'
import { Logger } from '@lib/state/Logger'
import { Theme } from '@lib/theme/ThemeManager'
import { readableFileSize } from '@lib/utils/File'

const ModelSpeculation = ({
    item,
    models,
    disabled,
}: {
    item: ModelListQueryType
    models: ModelListQueryType[]
    disabled: boolean
}) => {
    const { t } = useTranslation()
    const { color } = Theme.useTheme()
    const [attempt, setAttempt] = useState(0)
    const [error, setError] = useState<string>()
    useEffect(() => {
        if (item.model_type !== null) return
        let active = true
        void refreshModelCapabilities(item.id).catch((error: unknown) => {
            if (active) setError(String(error instanceof Error ? error.message : error))
        })
        return () => {
            active = false
        }
    }, [item.id, item.model_type, attempt])

    if (item.model_type === 'projector' || item.model_type === 'mtp_head') return null
    const report = async (action: () => Promise<unknown>) => {
        try {
            await action()
        } catch (error) {
            Logger.errorToast(t('model.speculation.updateFailed'), error)
        }
    }
    const builtin = item.model_type === 'main_with_nextn'
    const draft = models.find((model) => model.id === item.draftLink?.draft_id)
    const candidates = models.filter(
        (model) =>
            model.id !== item.id &&
            !Model.isInitialEntry(model) &&
            !Model.isMMPROJ(model.architecture) &&
            model.model_type !== 'projector' &&
            fileSidecar(model.file) !== 'mmproj' &&
            (!item.tokenizer_model ||
                !model.tokenizer_model ||
                item.tokenizer_model === model.tokenizer_model)
    )
    return (
        <View
            style={{
                paddingVertical: 16,
                borderTopWidth: 1,
                borderTopColor: color.neutral._400,
                gap: 12,
            }}>
            {item.model_type === null ? (
                <>
                    <TText color="400">{t('model.speculation.inspecting')}</TText>
                    {error ? (
                        <>
                            <TText style={{ color: color.warning._500 }}>{error}</TText>
                            <ThemedButton
                                label={t('common.actions.tryAgain')}
                                onPress={() => {
                                    setError(undefined)
                                    setAttempt((attempt) => attempt + 1)
                                }}
                            />
                        </>
                    ) : (
                        <ThemedSpinner />
                    )}
                </>
            ) : (
                <>
                    <ThemedSwitchRow
                        label={t('model.speculation.enabled')}
                        description={builtin ? t('model.speculation.builtin') : undefined}
                        value={item.speculation_enabled}
                        disabled={disabled}
                        onChangeValue={(value) => {
                            void report(() =>
                                setSpeculation(item.id, { speculation_enabled: value })
                            )
                        }}
                    />
                    {item.speculation_enabled && (
                        <>
                            {!builtin && (
                                <>
                                    <DropdownSheet
                                        data={candidates}
                                        selected={draft}
                                        keyExtractor={(model) => model.id}
                                        labelExtractor={(model) =>
                                            `${model.name}${model.model_type === 'mtp_head' || fileSidecar(model.file) === 'mtp' ? ` · ${t('model.speculation.head')}` : ''} (${readableFileSize(model.file_size)})`
                                        }
                                        placeholder={t('model.speculation.selectDraft')}
                                        modalTitle={t('model.speculation.selectDraft')}
                                        disabled={disabled}
                                        contentContainerStyle={{ paddingBottom: 16 }}
                                        onChangeValue={(model) =>
                                            report(() => linkDraftModel(item.id, model.id))
                                        }
                                    />
                                    {draft && (
                                        <View style={{ gap: 8 }}>
                                            <TText color="400" size={12}>
                                                {t('model.speculation.combinedSize', {
                                                    size: readableFileSize(
                                                        item.file_size + draft.file_size
                                                    ),
                                                })}
                                            </TText>
                                            <ThemedButton
                                                label={t('model.speculation.unlinkDraft')}
                                                iconName="disconnect"
                                                level="muted"
                                                variant="tertiary"
                                                disabled={disabled}
                                                onPress={() => {
                                                    void report(() => unlinkDraftModel(item.id))
                                                }}
                                            />
                                        </View>
                                    )}
                                </>
                            )}
                            <ThemedSlider
                                label={t('model.maxDraftTokens')}
                                value={item.draft_tokens}
                                onValueChange={(value) => {
                                    void report(() =>
                                        setSpeculation(item.id, { draft_tokens: value })
                                    )
                                }}
                                min={1}
                                max={8}
                                step={1}
                                disabled={disabled}
                            />
                        </>
                    )}
                </>
            )}
        </View>
    )
}
export default ModelSpeculation
