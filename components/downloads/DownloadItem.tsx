import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { View } from 'react-native'

import IconButton from '@components/buttons/IconButton'
import TText from '@components/text/TText'
import ListCard from '@components/views/ListCard'
import ProgressBar from '@components/views/ProgressBar'
import { pauseDownload, removeDownload, resumeDownload } from '@lib/downloads/manager'
import { type Download } from '@lib/downloads/store'
import { readableFileSize } from '@lib/utils/File'

const DownloadItem = ({ item }: { item: Download }) => {
    const { t } = useTranslation()
    const [attemptedResume, setAttemptedResume] = useState(false)
    const resumeFailed = item.status === 'failed' && attemptedResume
    const downloading = item.status === 'downloading'
    const waiting = item.status === 'pausing'
    const toggle = () => {
        if (downloading) void pauseDownload(item.id)
        else {
            setAttemptedResume(!!item.resumeState && !resumeFailed)
            void resumeDownload(item.id, resumeFailed)
        }
    }
    return (
        <ListCard
            active={false}
            style={{ padding: 16, flexDirection: 'column', alignItems: 'stretch', gap: 12 }}>
            <TText numberOfLines={1}>{item.name}</TText>
            <TText color="400" size={12}>
                {t(`downloads.status.${item.status}`)} · {readableFileSize(item.bytesWritten)}
                {item.totalBytes > 0 ? ` / ${readableFileSize(item.totalBytes)}` : ''}
            </TText>
            <ProgressBar
                progress={item.totalBytes ? (item.bytesWritten / item.totalBytes) * 100 : 0}
            />
            {!!item.error && (
                <TText color="400" size={12}>
                    {item.error}
                </TText>
            )}
            {resumeFailed && (
                <TText color="400" size={12}>
                    {t('downloads.restartHint')}
                </TText>
            )}
            <View
                style={{
                    flexDirection: 'row',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                }}>
                <IconButton
                    variant="tertiary"
                    level="error"
                    iconName={item.status === 'completed' ? 'check' : 'close'}
                    disabled={waiting}
                    onPress={() => {
                        void removeDownload(item.id)
                    }}
                />
                {item.status !== 'completed' && (
                    <IconButton
                        variant="tertiary"
                        iconName={downloading ? 'pause' : resumeFailed ? 'reload' : 'caret-right'}
                        accessibilityLabel={t(
                            downloading
                                ? 'common.actions.pause'
                                : resumeFailed
                                  ? 'common.actions.restart'
                                  : 'common.actions.resume'
                        )}
                        disabled={waiting}
                        onPress={() => {
                            void toggle()
                        }}
                    />
                )}
            </View>
        </ListCard>
    )
}
export default DownloadItem
