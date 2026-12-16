import { useTranslation } from 'react-i18next'
import { Text, View } from 'react-native'

import IconButton from '@components/buttons/IconButton'
import Alert from '@components/views/Alert'
import { APIConfiguration } from '@lib/engine/api/builder.types'
import { useConnectionStore } from '@lib/engine/api/connectionStore'
import { Logger } from '@lib/state/logger'
import { Theme } from '@lib/theme/themeManager'
import { FileOperations } from '@lib/utils/file'

type TemplateItemProps = {
    item: APIConfiguration
}

const TemplateItem: React.FC<TemplateItemProps> = ({ item }) => {
    const { t } = useTranslation()
    const { color, spacing, borderWidth, fontSize, borderRadius } = Theme.useTheme()

    const removeTemplate = useConnectionStore((state) => state.removeTemplate)

    const handleDelete = () => {
        Alert.alert({
            title: t('connections.templates.delete.title'),
            description: t('connections.templates.delete.description', { name: item.name }),
            buttons: [
                { label: t('common.actions.cancel') },
                {
                    label: t('connections.templates.delete.confirm'),
                    onPress: () => {
                        removeTemplate(item.name)
                    },
                    type: 'warning',
                },
            ],
        })
    }

    const handleExport = () => {
        FileOperations.saveStringToDownload(JSON.stringify(item), `${item.name}.json`, 'utf8').then(
            () => {
                Logger.infoToast(t('connections.templates.exported', { name: item.name }))
            }
        )
    }

    return (
        <View
            style={{
                borderColor: color.neutral._300,
                borderWidth: borderWidth.m,
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
                borderRadius: borderRadius.xl,
                flex: 1,
                paddingLeft: spacing.l,
                paddingRight: spacing.xl2,
                paddingVertical: spacing.xl,
            }}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <View style={{ marginLeft: spacing.xl }}>
                    <Text style={{ color: color.text._100, fontSize: fontSize.l }}>
                        {item.name}
                    </Text>
                </View>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <IconButton
                    onPress={handleDelete}
                    iconName="delete"
                    iconSize={24}
                    variant="tertiary"
                    level="error"
                />
                <IconButton
                    onPress={handleExport}
                    iconName="download"
                    iconSize={24}
                    variant="tertiary"
                />
            </View>
        </View>
    )
}

export default TemplateItem
