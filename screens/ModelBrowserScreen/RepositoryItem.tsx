import { useTranslation } from 'react-i18next'
import { View } from 'react-native'

import ListButton from '@components/buttons/ListButton'
import ThemedIcon from '@components/icons/ThemedIcon'
import TText from '@components/text/TText'
import type { BrowserRepository } from '@lib/downloads/huggingFace'
import { Theme } from '@lib/theme/themeManager'

const RepositoryItem = ({ item, onPress }: { item: BrowserRepository; onPress: () => void }) => {
    const { t } = useTranslation()
    const { color } = Theme.useTheme()
    return (
        <ListButton
            active={false}
            onPress={onPress}
            style={{ paddingHorizontal: 16, paddingVertical: 16, alignItems: 'center', gap: 12 }}>
            <View style={{ flex: 1, gap: 6 }}>
                <TText color="400" size={12}>
                    {item.id.split('/')[0]}
                </TText>
                <TText size={16}>{item.id.split('/').slice(1).join('/')}</TText>
                <TText size={12} color="400">
                    {t('model.browser.downloadCount', { count: item.downloads })}
                </TText>
            </View>
            <ThemedIcon iconName="right" size={16} color={color.text._400} />
        </ListButton>
    )
}
export default RepositoryItem
