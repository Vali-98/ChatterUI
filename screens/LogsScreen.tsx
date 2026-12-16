import { FlashList } from '@shopify/flash-list'
import { useTranslation } from 'react-i18next'
import { Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useShallow } from 'zustand/react/shallow'

import Alert from '@components/views/Alert'
import ContextMenu from '@components/views/ContextMenu'
import HeaderButton from '@components/views/HeaderButton'
import HeaderTitle from '@components/views/HeaderTitle'
import { Logger, LogLevel } from '@lib/state/logger'
import { Theme } from '@lib/theme/themeManager'
import { FileOperations } from '@lib/utils/file'

const LogsScreen = () => {
    const { t } = useTranslation()
    const { color } = Theme.useTheme()
    const { logs, flushLogs } = Logger.useLoggerStore(
        useShallow((state) => ({
            logs: state.logs,
            flushLogs: state.flushLogs,
        }))
    )

    const handleExportLogs = () => {
        if (!logs) return
        // eslint-disable-next-line i18next/no-literal-string
        const filename = `logs-chatterui-${Date.now()}.txt`
        const data = logs
            .map((item) => `${Logger.LevelName[item.level]} ${item.timestamp}: ${item.message}`)
            .join('\n')
        FileOperations.saveStringToDownload(data, filename, 'utf8')
            .then(() => {
                Logger.infoToast(t('logs.toast.downloadok'))
            })
            .catch((e) => {
                Logger.errorToast(t('logs.toast.downloaderror'), e)
            })
    }

    const handleFlushLogs = () => {
        Alert.alert({
            title: t('logs.alert.delete.title'),
            description: t('logs.alert.delete.description'),
            buttons: [
                { label: t('common.actions.cancel') },
                {
                    label: t('logs.alert.delete.title'),
                    onPress: async () => {
                        flushLogs()
                    },
                    type: 'warning',
                },
            ],
        })
    }

    const logColor: Record<LogLevel, string> = {
        [LogLevel.INFO]: 'white',
        [LogLevel.WARN]: 'yellow',
        [LogLevel.ERROR]: 'red',
        [LogLevel.DEBUG]: 'gray',
    }

    const headerRight = () => (
        <ContextMenu placement="bottom">
            <ContextMenu.Trigger icon="setting" />
            <ContextMenu.Body>
                <ContextMenu.Button
                    label={t('logs.export')}
                    icon="export"
                    onPress={() => {
                        handleExportLogs()
                    }}
                />
                <ContextMenu.Button
                    label={t('logs.flush')}
                    icon="delete"
                    onPress={() => {
                        handleFlushLogs()
                    }}
                    variant="warning"
                />
            </ContextMenu.Body>
        </ContextMenu>
    )

    return (
        <SafeAreaView
            edges={['bottom']}
            style={{
                flex: 1,
            }}>
            <HeaderTitle title={t('logs.title')} />
            <HeaderButton headerRight={headerRight} />
            <View
                style={{
                    borderColor: color.primary._500,
                    borderWidth: 1,
                    borderRadius: 16,
                    flex: 1,
                    margin: 16,
                    backgroundColor: '#000',

                    padding: 16,
                }}>
                <FlashList
                    maintainVisibleContentPosition={{ startRenderingFromBottom: true }}
                    data={logs}
                    keyExtractor={(item, index) => index.toString()}
                    renderItem={({ item }) => (
                        <Text
                            style={{
                                fontSize: 12,
                                color: logColor[item.level],
                            }}>
                            {Logger.LevelName[item.level]} {item.timestamp}: {item.message}
                        </Text>
                    )}
                />
            </View>
        </SafeAreaView>
    )
}

export default LogsScreen
