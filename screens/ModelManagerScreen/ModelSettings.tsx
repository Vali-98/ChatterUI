import { getThreads } from '@vali98/react-native-cpu-info'
import React, { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Platform, ScrollView } from 'react-native'
import { useMMKVBoolean } from 'react-native-mmkv'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useShallow } from 'zustand/react/shallow'

import ThemedButton from '@components/buttons/ThemedButton'
import HorizontalSelector from '@components/input/HorizontalSelector'
import ThemedSlider from '@components/input/ThemedSlider'
import ThemedSwitchRow from '@components/input/ThemedSwitchRow'
import SectionTitle from '@components/text/SectionTitle'
import Alert from '@components/views/Alert'
import HeaderTitle from '@components/views/HeaderTitle'
import { AppSettings } from '@lib/constants/appSettings'
import { useLocalModelResourceState } from '@lib/engine/generation/localResource'
import { useLocalPreferences } from '@lib/engine/Local/preferences'
import { deleteLocalSession, localSessionSize } from '@lib/engine/Local/sessions'
import useBackendDevices from '@lib/hooks/BackendDevices'
import { Logger } from '@lib/state/Logger'
import { Theme } from '@lib/theme/ThemeManager'
import { readableFileSize } from '@lib/utils/File'

const deviceLabels = { GPUOpenCL: 'OpenCL', HTP0: 'Hexagon', CPU: 'CPU' }

const ModelSettings = () => {
    const { spacing } = Theme.useTheme()
    const modelLoading = useLocalModelResourceState((state) => state.operations > 0)
    const { t } = useTranslation()
    const { config, setConfig } = useLocalPreferences(
        useShallow((state) => ({
            config: state.config,
            setConfig: state.setConfig,
        }))
    )

    const devices = useBackendDevices()

    const [saveKV, setSaveKV] = useMMKVBoolean(AppSettings.SaveLocalKV)
    const [autoloadLocal, setAutoloadLocal] = useMMKVBoolean(AppSettings.AutoLoadLocal)
    const [showModelInChat, setShowModelInChat] = useMMKVBoolean(AppSettings.ShowModelInChat)

    const [kvSize, setKVSize] = useState(localSessionSize)

    const warnOnKVMismatch = useLocalPreferences((state) => state.warnOnKVMismatch)
    const setWarnOnKVMismatch = useLocalPreferences((state) => state.setWarnOnKVMismatch)
    const handleDeleteKV = () => {
        Alert.alert({
            title: t('model.alert.deletekv.title'),
            description: t('model.alert.deletekv.description', { size: readableFileSize(kvSize) }),
            buttons: [
                { label: t('common.actions.cancel') },
                {
                    label: t('model.alert.deletekv.title'),
                    onPress: async () => {
                        deleteLocalSession()
                        Logger.info(t('model.toast.deletekv'))
                        setKVSize(localSessionSize())
                    },
                    type: 'warning',
                },
            ],
        })
    }

    return (
        <SafeAreaView
            edges={['bottom']}
            style={{ flex: 1, paddingTop: spacing.xl, paddingHorizontal: spacing.xl }}>
            <HeaderTitle title={t('model.settings.title')} />
            <ScrollView
                showsVerticalScrollIndicator={false}
                style={{ flex: 1 }}
                contentContainerStyle={{ rowGap: 8, paddingBottom: 24 }}>
                <SectionTitle>{t('model.settings.cpu')}</SectionTitle>
                {config && (
                    <>
                        <ThemedSlider
                            label={t('model.maxcontext')}
                            value={config.context_length}
                            onValueChange={(value) =>
                                setConfig({ ...config, context_length: value })
                            }
                            min={1024}
                            max={32768}
                            step={1024}
                            disabled={modelLoading}
                        />
                        <ThemedSlider
                            label={t('model.threads')}
                            value={config.threads}
                            onValueChange={(value) => setConfig({ ...config, threads: value })}
                            min={1}
                            max={getThreads()}
                            step={1}
                            disabled={modelLoading}
                        />

                        <ThemedSlider
                            label={t('model.batch')}
                            value={config.batch}
                            onValueChange={(value) => setConfig({ ...config, batch: value })}
                            min={16}
                            max={1024}
                            step={16}
                            disabled={modelLoading}
                        />

                        {(Platform.OS === 'ios' || devices.length > 1) && (
                            <ThemedSlider
                                label={t('model.gpulayers')}
                                value={config.gpu_layers}
                                onValueChange={(value) =>
                                    setConfig({ ...config, gpu_layers: value })
                                }
                                min={0}
                                max={100}
                                step={1}
                                disabled={modelLoading}
                            />
                        )}

                        <ThemedSwitchRow
                            label={t('model.contextshift')}
                            value={config.ctx_shift}
                            onChangeValue={(value) => {
                                setConfig({ ...config, ctx_shift: value })
                            }}
                        />

                        {devices.length > 1 && (
                            <HorizontalSelector
                                viewStyle={{ paddingBottom: 12 }}
                                label={t('model.backenddev')}
                                values={devices.map((item) => ({
                                    label: deviceLabels[item as keyof typeof deviceLabels] ?? item,
                                    value: item,
                                }))}
                                selected={config.devices?.[0]}
                                onPress={(value) => {
                                    const devices = value === 'CPU' ? [value] : [value, 'CPU']
                                    setConfig({ ...config, devices })
                                }}
                            />
                        )}
                    </>
                )}
                <SectionTitle>{t('model.settings.advanced')}</SectionTitle>
                <ThemedSwitchRow
                    label={t('model.modelnamechat')}
                    value={showModelInChat}
                    onChangeValue={setShowModelInChat}
                />
                <ThemedSwitchRow
                    label={t('model.autoload')}
                    value={autoloadLocal}
                    onChangeValue={setAutoloadLocal}
                />
                <ThemedSwitchRow
                    label={t('model.savekv')}
                    value={saveKV}
                    onChangeValue={setSaveKV}
                    description={t('model.savekvdesc')}
                />
                {saveKV && (
                    <ThemedSwitchRow
                        label={t('model.warnKVMismatch')}
                        description={t('model.warnKVMismatchDescription')}
                        value={warnOnKVMismatch}
                        onChangeValue={setWarnOnKVMismatch}
                    />
                )}
                {saveKV && (
                    <ThemedButton
                        viewStyle={{ marginTop: 8 }}
                        label={t('model.purgekv', { size: readableFileSize(kvSize) })}
                        onPress={handleDeleteKV}
                        variant="secondary"
                        level="error"
                        disabled={kvSize === 0}
                    />
                )}
            </ScrollView>
        </SafeAreaView>
    )
}

export default ModelSettings
