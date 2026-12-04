import { getDocumentAsync } from 'expo-document-picker'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import ThemedButton, { type ThemedButtonProps } from '@components/buttons/ThemedButton'
import Alert from '@components/views/Alert'
import { restoreBackup } from '@lib/backup/actions'

import BackupProgressModal, { type BackupActivity } from './BackupProgressModal'

type RestoreBackupButtonProps = Pick<
    ThemedButtonProps,
    'variant' | 'level' | 'viewStyle' | 'disabled' | 'labelStyle' | 'iconStyle'
>

const RestoreBackupButton = ({ disabled, ...props }: RestoreBackupButtonProps) => {
    const { t } = useTranslation()
    const [picking, setPicking] = useState(false)
    const [activity, setActivity] = useState<BackupActivity>()
    const showError = (error: unknown) =>
        Alert.alert({
            title: t('settings.backup.failed'),
            description: error instanceof Error ? error.message : String(error),
            buttons: [{ label: t('common.actions.close') }],
        })
    const restore = async (uri: string) => {
        setActivity({ stage: 'preparing' })
        try {
            await restoreBackup(uri, (stage, progress) => setActivity({ stage, progress }))
        } catch (error) {
            showError(error)
        } finally {
            setActivity(undefined)
        }
    }
    const pick = async () => {
        setPicking(true)
        try {
            const result = await getDocumentAsync({
                type: ['application/zip', 'application/x-zip-compressed'],
                copyToCacheDirectory: true,
            })
            if (result.canceled) return
            Alert.alert({
                title: t('settings.backup.restore'),
                description: t('settings.backup.replaceWarning'),
                buttons: [
                    { label: t('common.actions.cancel') },
                    {
                        label: t('settings.backup.restore'),
                        type: 'warning',
                        onPress: () => restore(result.assets[0].uri),
                    },
                ],
            })
        } catch (error) {
            showError(error)
        } finally {
            setPicking(false)
        }
    }
    return (
        <>
            <ThemedButton
                {...props}
                label={t('settings.backup.restore')}
                iconName="import"
                disabled={disabled || picking || !!activity}
                onPress={pick}
            />
            <BackupProgressModal activity={activity} />
        </>
    )
}
export default RestoreBackupButton
