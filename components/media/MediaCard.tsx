import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { View, type StyleProp, type ViewStyle } from 'react-native'

import IconButton from '@components/buttons/IconButton'
import TText from '@components/text/TText'
import { Theme } from '@lib/theme/ThemeManager'

export type MediaCardProps = {
    name: string
    onRemove?: () => void
    viewStyle?: StyleProp<ViewStyle>
}

const MediaCard = ({
    name,
    onRemove,
    viewStyle,
    children,
}: MediaCardProps & { children: ReactNode }) => {
    const { color } = Theme.useTheme()
    const { t } = useTranslation()
    return (
        <View
            style={[
                {
                    width: 144,
                    height: 184,
                    borderRadius: 12,
                    borderWidth: 1,
                    borderColor: color.neutral._300,
                    backgroundColor: color.neutral._100,
                    overflow: 'hidden',
                },
                viewStyle,
            ]}>
            <View style={{ flex: 1 }}>{children}</View>
            <View
                style={{
                    height: 44,
                    justifyContent: 'center',
                    paddingHorizontal: 8,
                    borderTopWidth: 1,
                    borderTopColor: color.neutral._300,
                }}>
                <TText size={12} numberOfLines={2} ellipsizeMode="middle">
                    {name}
                </TText>
            </View>
            {onRemove && (
                <IconButton
                    iconName="close"
                    iconSize={16}
                    accessibilityLabel={t('chat.attachments.remove')}
                    onPress={(event) => {
                        event.stopPropagation()
                        onRemove()
                    }}
                    viewStyle={{
                        position: 'absolute',
                        top: 6,
                        right: 6,
                        paddingHorizontal: 5,
                        paddingVertical: 5,
                        borderRadius: 16,
                        borderWidth: 1,
                        borderColor: color.neutral._400,
                        backgroundColor: color.neutral._100,
                    }}
                />
            )}
        </View>
    )
}

export default MediaCard
