import { setBackgroundColorAsync } from 'expo-system-ui'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ScrollView, View, useColorScheme } from 'react-native'
import { useMMKVBoolean } from 'react-native-mmkv'
import { SafeAreaView } from 'react-native-safe-area-context'

import HorizontalSelector from '@components/input/HorizontalSelector'
import ThemedSwitchRow from '@components/input/ThemedSwitchRow'
import ChatAppearancePreview from '@components/settings/ChatAppearancePreview'
import ThemePicker, { type ThemeTarget } from '@components/settings/ThemePicker'
import SectionTitle from '@components/text/SectionTitle'
import HeaderTitle from '@components/views/HeaderTitle'
import { AppSettings } from '@lib/constants/appSettings'
import { AppDirectory } from '@lib/constants/directories'
import { useBackgroundStore } from '@lib/state/backgroundImage'
import { ChatStyle } from '@lib/state/chatStyle'
import { Theme } from '@lib/theme/themeManager'

import StyleSettings from './StyleSettings'

const AppearanceSettings = () => {
    const { t } = useTranslation()
    const system = useColorScheme()
    const [target, setTarget] = useState<ThemeTarget>(system === 'dark' ? 'dark' : 'light')
    const { color } = Theme.useTheme()
    const themes = Theme.useColorState()
    const previewName = themes.useSystemDarkMode
        ? target === 'dark'
            ? themes.darkColorName
            : themes.lightColorName
        : themes.colorName
    const previewTheme = Theme.resolveColor(previewName, themes.customColors)
    const textStyle = ChatStyle.useChatStyle()
    const background = useBackgroundStore((state) => state.image)
    const [wide, setWide] = useMMKVBoolean(AppSettings.WideChatMode)
    const [alternate, setAlternate] = useMMKVBoolean(AppSettings.AlternatingChatMode)
    useEffect(() => {
        void setBackgroundColorAsync(color.neutral._100)
    }, [color.neutral._100])
    return (
        <SafeAreaView edges={['bottom']} style={{ flex: 1 }}>
            <HeaderTitle title={t('settings.categories.appearance.title')} />
            <ScrollView contentContainerStyle={{ paddingBottom: 32 }}>
                <View style={{ paddingHorizontal: 16, rowGap: 24 }}>
                    <ThemePicker target={target} onTargetChange={setTarget} />
                    <View
                        style={{
                            backgroundColor: color.neutral._100,
                        }}>
                        <ChatAppearancePreview
                            color={previewTheme}
                            fontSize={textStyle.fontSize}
                            textWeight={textStyle.textWeight}
                            wide={wide}
                            alternate={alternate}
                            backgroundUri={
                                background ? AppDirectory.Assets + background : undefined
                            }
                        />
                    </View>

                    <View
                        style={{
                            borderTopWidth: 1,
                            borderTopColor: color.neutral._300,
                            paddingTop: 20,
                            rowGap: 12,
                        }}>
                        <SectionTitle>{t('settings.chatstyle.title')}</SectionTitle>
                        <HorizontalSelector
                            label={t('settings.chatstyle.fontSize')}
                            values={ChatStyle.SIZES.map((value) => ({
                                value: value,
                                label: value.toUpperCase(),
                            }))}
                            selected={textStyle.fontSize}
                            onPress={textStyle.setFontSize}
                        />
                        <HorizontalSelector
                            label={t('settings.chatstyle.fontWeight')}
                            values={ChatStyle.WEIGHTS.map((value) => ({
                                value: value,
                                label: value,
                            }))}
                            selected={textStyle.textWeight}
                            onPress={textStyle.setTextWeight}
                        />
                        <ThemedSwitchRow
                            label={t('settings.chatwindow.wideChat')}
                            description={t('settings.chatwindow.wideChatDescription')}
                            value={wide}
                            onChangeValue={setWide}
                        />
                        <ThemedSwitchRow
                            label={t('settings.chatwindow.alternatePositions')}
                            description={t('settings.chatwindow.alternatePositionsDescription')}
                            value={alternate}
                            onChangeValue={setAlternate}
                        />
                    </View>
                    <View
                        style={{
                            borderTopWidth: 1,
                            borderTopColor: color.neutral._300,
                            paddingTop: 20,
                        }}>
                        <StyleSettings />
                    </View>
                </View>
            </ScrollView>
        </SafeAreaView>
    )
}

export default AppearanceSettings
