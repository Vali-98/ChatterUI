import AntDesign from '@react-native-vector-icons/ant-design/static'
import { useRouter } from 'expo-router'
import React from 'react'
import { useTranslation } from 'react-i18next'
import { Text, TouchableOpacity, View } from 'react-native'

import { useLocalRuntime } from '@lib/engine/Local/runtime'
import { Theme } from '@lib/theme/ThemeManager'

const ChatModelName = () => {
    const { t } = useTranslation()
    const model = useLocalRuntime((state) => state.session?.model)
    const { color, spacing, borderRadius } = Theme.useTheme()

    const router = useRouter()
    return (
        <View
            style={{
                marginVertical: spacing.s,
                marginHorizontal: spacing.xl,
                backgroundColor: color.neutral._200,
                borderRadius: borderRadius.m,
                paddingHorizontal: spacing.xl,
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
            }}>
            <Text
                numberOfLines={1}
                style={{
                    overflow: 'hidden',
                    flex: 1,
                    color: model ? color.primary._700 : color.text._400,
                }}>
                {model ? model.name : t('chat.model.noModelLoaded')}
            </Text>
            <TouchableOpacity
                onPress={() => router.push('/models')}
                style={{ paddingLeft: spacing.xl2, paddingVertical: spacing.m }}>
                <AntDesign name="caret-right" color={color.primary._500} size={18} />
            </TouchableOpacity>
        </View>
    )
}

export default ChatModelName
