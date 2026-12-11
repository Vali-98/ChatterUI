import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ScrollView, StyleSheet, Text, View } from 'react-native'
import { useShallow } from 'zustand/react/shallow'

import DropdownSheet from '@components/input/DropdownSheet'
import MultiDropdownSheet from '@components/input/MultiDropdownSheet'
import ThemedTextInput from '@components/input/ThemedTextInput'
import Alert from '@components/views/Alert'
import BottomSheet, { BottomSheetRef } from '@components/views/BottomSheet'
import BottomSheetControls, { BottomSheetButton } from '@components/views/BottomSheetControls'
import { CLAUDE_VERSION } from '@lib/constants/generation'
import { Connection, useConnectionStore } from '@lib/engine/API/connectionStore'
import { Logger } from '@lib/state/Logger'
import { Theme } from '@lib/theme/ThemeManager'
import { getNestedValue } from '@lib/utils/Parsing'

type ConnectionEditorProps = {
    ref: BottomSheetRef
    originalValues: Connection
}

const ConnectionEditor: React.FC<ConnectionEditorProps> = ({ ref, originalValues }) => {
    const { color, fontSize } = Theme.useTheme()
    const styles = useStyles()
    const { t } = useTranslation()

    const { updateConnection, getTemplates, removeConnection, addConnection, showCustomFields } =
        useConnectionStore(
            useShallow((state) => ({
                removeConnection: state.removeConnection,
                getTemplates: state.getTemplates,
                updateConnection: state.updateConnection,
                addConnection: state.addConnection,
                showCustomFields: state.preferences.showCustomFields,
            }))
        )

    const [values, setValues] = useState<Connection>(originalValues)
    const [isOpen, setIsOpen] = useState(false)
    const [modelResult, setModelResult] = useState<{
        models: unknown[]
        status: 'idle' | 'loading' | 'ready' | 'failed'
    }>({ models: [], status: 'idle' })

    const template = useMemo(() => {
        return getTemplates().find((item) => item.name === values.configName) ?? getTemplates()[0]
    }, [values.configName, getTemplates])

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setValues(originalValues)
    }, [originalValues])

    useEffect(() => {
        const enabled = isOpen && template.features.useModel && !!values.modelEndpoint.trim()
        // eslint-disable-next-line react-hooks/set-state-in-effect -- Discard results for the previous request before fetching with changed credentials.
        setModelResult({ models: [], status: enabled ? 'loading' : 'idle' })
        if (!enabled) return
        const controller = new AbortController()
        const timer = setTimeout(async () => {
            const headers: Record<string, string> = {}
            if (template.features.useKey)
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
    }, [isOpen, template, values.modelEndpoint, values.key])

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
                            await removeConnection(originalValues.id)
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
            onClose={() => setIsOpen(false)}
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
                                value={values.endpoint}
                                onChangeText={(value) => {
                                    setValues({ ...values, endpoint: value })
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
                            value={values.key}
                            onChangeText={(value) => {
                                setValues({ ...values, key: value })
                            }}
                        />
                    )}

                    {template.ui.editableModelPath && (
                        <ThemedTextInput
                            label={t('connections.editor.modelUrl')}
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

                    {template.features.useFirstMessage && (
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
                    {template.features.usePrefill && (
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
                    {showCustomFields && (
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
                    <BottomSheetButton
                        variant="secondary"
                        iconName="delete"
                        label={t('common.actions.delete')}
                        onPress={handleDelete}
                        level="error"
                    />
                    <BottomSheetButton
                        variant="tertiary"
                        iconName="copy"
                        label={t('common.actions.clone')}
                        onPress={() => {
                            const newName = values.friendlyName + ` (${t('common.actions.clone')})`
                            const newValue = { ...values, friendlyName: newName }
                            addConnection(newValue)
                            ref.current?.close()
                        }}
                    />
                    <BottomSheetButton
                        variant="secondary"
                        label={t('common.actions.save')}
                        iconName="save"
                        onPress={() => {
                            updateConnection(originalValues.id, values)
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
