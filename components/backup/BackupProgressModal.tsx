import { useTranslation } from 'react-i18next'
import { Modal, View } from 'react-native'
import { Bar } from 'react-native-progress'

import TText from '@components/text/TText'
import type { BackupProgress } from '@lib/backup/actions'
import { Theme } from '@lib/theme/ThemeManager'

export type BackupActivity = { stage: Parameters<BackupProgress>[0]; progress?: number }

const BackupProgressModal = ({ activity }: { activity?: BackupActivity }) => {
    const { t } = useTranslation()
    const { color } = Theme.useTheme()
    return (
        <Modal visible={!!activity} transparent animationType="fade" onRequestClose={() => {}}>
            <View
                style={{
                    flex: 1,
                    justifyContent: 'center',
                    paddingHorizontal: 24,
                    backgroundColor: color.neutral._100,
                }}>
                {activity && (
                    <View style={{ rowGap: 16 }}>
                        <TText size={24} style={{ textAlign: 'center' }}>
                            {t(`settings.backup.stage.${activity.stage}`)}
                        </TText>
                        <Bar
                            width={null}
                            height={14}
                            borderRadius={7}
                            borderWidth={0}
                            color={color.primary._500}
                            unfilledColor={color.neutral._300}
                            indeterminate={activity.progress === undefined}
                            progress={Math.max(0, Math.min(100, activity.progress ?? 0)) / 100}
                        />
                        {activity.progress !== undefined && (
                            <TText color="400" size={16} style={{ textAlign: 'center' }}>
                                {`${Math.floor(Math.max(0, Math.min(100, activity.progress)))}%`}
                            </TText>
                        )}
                    </View>
                )}
                <TText color="400" style={{ marginTop: 16, textAlign: 'center' }}>
                    {t('settings.backup.keepOpen')}
                </TText>
            </View>
        </Modal>
    )
}
export default BackupProgressModal
