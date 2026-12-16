import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ScrollView, StyleSheet, Text, View } from 'react-native'

import DropdownSheet from '@components/input/DropdownSheet'
import MultiDropdownSheet from '@components/input/MultiDropdownSheet'
import ThemedTextInput from '@components/input/ThemedTextInput'
import Alert from '@components/views/Alert'
import BottomSheet, { BottomSheetRef } from '@components/views/BottomSheet'
import BottomSheetControls, { BottomSheetButton } from '@components/views/BottomSheetControls'
import { CLAUDE_VERSION } from '@lib/constants/generation'
import type { APIConfiguration } from '@lib/engine/api/builder.types'
import {
    type ConnectionDraft,
    getModelEndpoint,
    isConnectionReady,
    requiresConnectionKey,
} from '@lib/engine/api/connection'
import { Logger } from '@lib/state/logger'
import { Theme } from '@lib/theme/themeManager'
import { getNestedValue } from '@lib/utils/parsing'

type ConnectionEditorProps = {
    ref: BottomSheetRef
    originalValues: ConnectionDraft
    template: APIConfiguration
    onSave: (values: ConnectionDraft) => void
    onDelete?: () => Promise<void>
    onClone?: (values: ConnectionDraft) => void
    onClose?: () => void
    showAdvancedFields?: boolean
    showCustomFields?: boolean
}

const ConnectionEditor = ({
    ref,
    originalValues,
    template,
    onSave,
    onDelete,
    onClone,
    onClose,
    showAdvancedFields = true,
    showCustomFields = false,
}: ConnectionEditorProps) => {
    const { color, fontSize } = Theme.useTheme()
    const styles = useStyles()
    const { t } = useTranslation()
    const [values, setValues] = useState<ConnectionDraft>(originalValues)
    const [attempt, setAttempt] = useState(0)
    const [isOpen, setIsOpen] = useState(false)
    const [modelResult, setModelResult] = useState<{
        models: unknown[]
        status: 'idle' | 'loading' | 'ready' | 'failed'
    }>({ models: [], status: 'idle' })

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setValues(originalValues)
    }, [originalValues])

    useEffect(() => {
        const enabled =
            isOpen &&
            template.features.useModel &&
            !!values.modelEndpoint.trim() &&
            (!requiresConnectionKey(template) || !!values.key.trim())
        // eslint-disable-next-line react-hooks/set-state-in-effect -- Discard results for the previous request before fetching with changed credentials.
        setModelResult({ models: [], status: enabled ? 'loading' : 'idle' })
        if (!enabled) return
        const controller = new AbortController()
        const timer = setTimeout(async () => {
            const headers: Record<string, string> = {}
            if (template.features.useKey && values.key)
                headers[template.request.authHeader] = template.request.authPrefix + values.key
            if (template.name === 'Claude') headers['anthropic-version'] = CLAUDE_VERSION
            try {
                const response = await fetch(values.modelEndpoint, {
                    headers,
                    signal: controller.signal,
                })
                if (!response.ok) throw new Error(String(response.status))
                const models = getNestedValue(await response.json(), template.model.modelListParser)
                if (!Array.isArray(models)) throw new Error()
                if (!controller.signal.aborted) setModelResult({ models, status: 'ready' })
            } catch {
                if (!controller.signal.aborted) setModelResult({ models: [], status: 'failed' })
            }
        }, 300)
        return () => {
            clearTimeout(timer)
            controller.abort()
        }
    }, [isOpen, template, values.modelEndpoint, values.key, attempt])

    const handleDelete = () => {
        Alert.alert({
            title: t('connections.item.delete.title'),
            description: t('connections.item.delete.description', {
                name: originalValues.friendlyName,
            }),
            buttons: [
                { label: t('common.actions.cancel') },
                {
                    label: t('connections.item.delete.button'),
                    onPress: async () => {
                        try {
                            await onDelete?.()
                            ref.current?.close()
                        } catch (error) {
                            Logger.errorToast(t('connections.item.delete.title'), error)
                        }
                    },
                    type: 'warning',
                },
            ],
        })
    }

    if (values.configName !== template.name) {
        Logger.errorToast(
            t('connections.editor.invalidTemplate'),
            `${template.name} - ${values.configName}`
        )
    }

    return (
        <BottomSheet
            sheetStyle={{ flex: 2, maxHeight: '80%' }}
            ref={ref}
            onOpen={() => setIsOpen(true)}
            onClose={() => {
                setIsOpen(false)
                onClose?.()
            }}
            bodyContainerStyle={[{ paddingHorizontal: 16, paddingVertical: 16 }, { flex: 1 }]}>
            <View style={styles.mainContainer}>
                <Text
                    style={{
                        color: color.text._100,
                        fontSize: fontSize.xl2,
                        fontWeight: '500',
                        paddingBottom: 16,
                    }}>
                    {t('connections.editor.title')}
                </Text>

                <ScrollView
                    style={{ flex: 1 }}
                    showsVerticalScrollIndicator={false}
                    contentContainerStyle={{ rowGap: 16, paddingBottom: 32 }}>
                    <ThemedTextInput
                        label={t('connections.editor.friendlyName')}
                        value={values.friendlyName}
                        onChangeText={(value) => {
                            setValues({ ...values, friendlyName: value })
                        }}
                    />

                    {template.ui.editableCompletionPath && (
                        <View>
                            <ThemedTextInput
                                label={t('connections.editor.completionUrl')}
                                autoCapitalize="none"
                                autoCorrect={false}
                                value={values.endpoint}
                                onChangeText={(value) => {
                                    setValues({
                                        ...values,
                                        endpoint: value,
                                        modelEndpoint: getModelEndpoint(values, value),
                                    })
                                }}
                            />
                            <Text style={styles.hintText}>
                                {t('connections.editor.fullUrlHint')}
                            </Text>
                        </View>
                    )}

                    {template.features.useKey && (
                        <ThemedTextInput
                            secureTextEntry
                            label={t('connections.editor.apiKey')}
                            autoCapitalize="none"
                            autoCorrect={false}
                            value={values.key}
                            onChangeText={(value) => {
                                setValues({ ...values, key: value })
                            }}
                        />
                    )}

                    {template.ui.editableModelPath && (
                        <ThemedTextInput
                            label={t('connections.editor.modelUrl')}
                            autoCapitalize="none"
                            autoCorrect={false}
                            value={values.modelEndpoint}
                            onChangeText={(value) => setValues({ ...values, modelEndpoint: value })}
                        />
                    )}

                    {template.features.useModel && (
                        <View style={{ rowGap: 4 }}>
                            <Text style={styles.title}>{t('connections.editor.model')}</Text>
                            {modelResult.status !== 'idle' && (
                                <Text
                                    style={{
                                        color:
                                            modelResult.status === 'failed'
                                                ? color.error._400
                                                : modelResult.status === 'ready'
                                                  ? color.primary._500
                                                  : color.text._400,
                                        fontSize: fontSize.s,
                                    }}>
                                    {t(`connections.models.${modelResult.status}`)}
                                </Text>
                            )}
                            {modelResult.status === 'failed' && (
                                <BottomSheetButton
                                    variant="tertiary"
                                    label={t('common.actions.tryAgain')}
                                    onPress={() => setAttempt((value) => value + 1)}
                                />
                            )}
                            <View
                                style={{
                                    flexDirection: 'row',
                                    alignItems: 'center',
                                    columnGap: 8,
                                }}>
                                {!template.features.multipleModels && (
                                    <DropdownSheet
                                        keyExtractor={(item) =>
                                            String(getNestedValue(item, template.model.nameParser))
                                        }
                                        containerStyle={{ flex: 1 }}
                                        selected={values.model}
                                        data={modelResult.models}
                                        labelExtractor={(value) => {
                                            return getNestedValue(value, template.model.nameParser)
                                        }}
                                        onChangeValue={(item) => {
                                            setValues({ ...values, model: item })
                                        }}
                                        search={modelResult.models.length > 10}
                                        disabled={modelResult.status !== 'ready'}
                                        modalTitle={t('connections.editor.selectModel')}
                                    />
                                )}
                                {template.features.multipleModels && (
                                    <MultiDropdownSheet
                                        keyExtractor={(item) =>
                                            String(getNestedValue(item, template.model.nameParser))
                                        }
                                        containerStyle={{ flex: 1 }}
                                        selected={values?.model ?? []}
                                        data={modelResult.models}
                                        labelExtractor={(value) => {
                                            return getNestedValue(value, template.model.nameParser)
                                        }}
                                        onChangeValue={(item) => {
                                            setValues({ ...values, model: item })
                                        }}
                                        search={modelResult.models.length > 10}
                                        disabled={modelResult.status !== 'ready'}
                                        modalTitle={t('connections.editor.selectModel')}
                                    />
                                )}
                            </View>
                        </View>
                    )}

                    {showAdvancedFields && template.features.useFirstMessage && (
                        <View>
                            <ThemedTextInput
                                label={t('connections.editor.firstMessage')}
                                value={values.firstMessage}
                                onChangeText={(value) => {
                                    setValues({ ...values, firstMessage: value })
                                }}
                            />
                            <Text style={styles.hintText}>
                                {t('connections.editor.firstMessageHint')}
                            </Text>
                        </View>
                    )}
                    {showAdvancedFields && template.features.usePrefill && (
                        <View>
                            <ThemedTextInput
                                label={t('connections.editor.prefill')}
                                value={values.prefill}
                                onChangeText={(value) => {
                                    setValues({ ...values, prefill: value })
                                }}
                            />
                            <Text style={styles.hintText}>
                                {t('connections.editor.prefillHint')}
                            </Text>
                        </View>
                    )}
                    {showAdvancedFields && showCustomFields && (
                        <ThemedTextInput
                            label={t('connections.editor.customFields')}
                            value={values.customFields ?? ''}
                            onChangeText={(value) => {
                                setValues({ ...values, customFields: value })
                            }}
                            multiline
                            numberOfLines={4}
                        />
                    )}
                </ScrollView>
                <BottomSheetControls>
                    {onDelete && (
                        <BottomSheetButton
                            variant="secondary"
                            iconName="delete"
                            label={t('common.actions.delete')}
                            onPress={handleDelete}
                            level="error"
                        />
                    )}
                    {onClone && (
                        <BottomSheetButton
                            variant="tertiary"
                            iconName="copy"
                            label={t('common.actions.clone')}
                            onPress={() => {
                                const newName =
                                    values.friendlyName + ` (${t('common.actions.clone')})`
                                const newValue = { ...values, friendlyName: newName }
                                onClone(newValue)
                                ref.current?.close()
                            }}
                        />
                    )}
                    <BottomSheetButton
                        variant="secondary"
                        label={t('common.actions.save')}
                        iconName="save"
                        disabled={!isConnectionReady(values, template)}
                        onPress={() => {
                            if (!isConnectionReady(values, template)) return
                            onSave(values)
                            ref.current?.close()
                        }}
                    />
                </BottomSheetControls>
            </View>
        </BottomSheet>
    )
}

export default ConnectionEditor

const useStyles = () => {
    const { color, spacing } = Theme.useTheme()
    return StyleSheet.create({
        mainContainer: {
            flex: 1,
        },

        title: {
            color: color.text._100,
        },

        hintText: {
            paddingTop: spacing.s,
            color: color.text._400,
        },
    })
}
