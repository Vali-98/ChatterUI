import { useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { View } from 'react-native'

import ContextMenu from '@components/views/ContextMenu'
import { Model } from '@lib/state/models'

type ModelNewMenuProps = {
    modelImporting: boolean
    setModelImporting: (b: boolean) => void
}

const ModelNewMenu: React.FC<ModelNewMenuProps> = ({ modelImporting, setModelImporting }) => {
    const { t } = useTranslation()
    const router = useRouter()
    const handleSetExternal = async (close: () => void) => {
        close()
        if (modelImporting) return
        setModelImporting(true)
        try {
            await Model.actions.linkModelExternal()
        } finally {
            setModelImporting(false)
        }
    }

    const handleImportModel = async (close: () => void) => {
        close()
        if (modelImporting) return
        setModelImporting(true)
        try {
            await Model.actions.importModel()
        } finally {
            setModelImporting(false)
        }
    }

    return (
        <View>
            <ContextMenu placement="bottom" disabled={modelImporting}>
                <ContextMenu.Trigger icon="file-add" />
                <ContextMenu.Body>
                    <ContextMenu.Button
                        label={t('model.browser.open')}
                        icon="download"
                        onPress={() => router.push('/modelBrowser')}
                    />
                    <ContextMenu.Button
                        label={t('model.copymodel')}
                        icon="import"
                        closeOnPress={false}
                        onPress={handleImportModel}
                    />
                    <ContextMenu.Button
                        label={t('model.externalmodel')}
                        icon="link"
                        closeOnPress={false}
                        onPress={handleSetExternal}
                    />
                </ContextMenu.Body>
            </ContextMenu>
        </View>
    )
}

export default ModelNewMenu
