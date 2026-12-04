import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { View } from 'react-native'

import BackupProgressModal from '@components/backup/BackupProgressModal'
import RestoreBackupButton from '@components/backup/RestoreBackupButton'
import ThemedButton from '@components/buttons/ThemedButton'
import ThemedSwitchRow from '@components/input/ThemedSwitchRow'
import SectionTitle from '@components/text/SectionTitle'
import TText from '@components/text/TText'
import Alert from '@components/views/Alert'
import { exportBackup, exportDatabase, type BackupProgress } from '@lib/backup/actions'

const DatabaseSettings = () => {
    const { t } = useTranslation()
    const [includeApiKeys, setIncludeApiKeys] = useState(false)
    const [activity, setActivity] = useState<{
        stage: Parameters<BackupProgress>[0]
        progress?: number
    }>()
    const run = async (operation: (report: BackupProgress) => Promise<void>) => {
        setActivity({ stage: 'preparing' })
        try {
            await operation((stage, progress) => setActivity({ stage, progress }))
        } catch (error) {
            Alert.alert({
                title: t('settings.backup.failed'),
                description: String(error instanceof Error ? error.message : error),
                buttons: [{ label: t('common.actions.close') }],
            })
        } finally {
            setActivity(undefined)
        }
    }
    return (
        <View style={{ rowGap: 8 }}>
            <SectionTitle>{t('settings.backup.title')}</SectionTitle>
            <TText color="400">{t('settings.backup.description')}</TText>
            <ThemedSwitchRow
                label={t('settings.backup.includeKeys')}
                description={t('settings.backup.keyWarning')}
                value={includeApiKeys}
                onChangeValue={setIncludeApiKeys}
            />
            <ThemedButton
                label={t('settings.backup.export')}
                disabled={!!activity}
                onPress={() =>
                    Alert.alert({
                        title: t('settings.backup.create'),
                        description: t('settings.backup.createDescription'),
                        buttons: [
                            { label: t('common.actions.cancel') },
                            {
                                label: t('common.actions.create'),
                                onPress: () =>
                                    run(async (report) => {
                                        await exportBackup(includeApiKeys, report)
                                        Alert.alert({
                                            title: t('settings.backup.saved'),
                                            description: t('settings.backup.savedDescription'),
                                            buttons: [{ label: t('common.actions.close') }],
                                        })
                                    }),
                            },
                        ],
                    })
                }
            />
            <RestoreBackupButton disabled={!!activity} />
            <SectionTitle>{t('settings.backup.databaseTitle')}</SectionTitle>
            <ThemedButton
                label={t('settings.backup.exportDatabase')}
                level="muted"
                disabled={!!activity}
                onPress={() => run(exportDatabase)}
            />
            <BackupProgressModal activity={activity} />
        </View>
    )
}
export default DatabaseSettings
