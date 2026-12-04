import { useTranslation } from 'react-i18next'
import { ScrollView, View } from 'react-native'
import Animated, { FadeInUp } from 'react-native-reanimated'

import ChatAppearancePreview from '@components/settings/ChatAppearancePreview'
import ThemePalettePicker from '@components/settings/ThemePalettePicker'
import TText from '@components/text/TText'
import { useOnboardingStore } from '@lib/onboarding/store'
import { DefaultColorSchemes } from '@lib/theme/ThemeColor'
import { Theme, ThemePreview } from '@lib/theme/ThemeManager'

const AppearanceSetup = () => {
    const selected = useOnboardingStore((state) => state.theme)
    const onSelect = useOnboardingStore((state) => state.setTheme)
    const { t } = useTranslation()
    const customColors = Theme.useColorState((state) => state.customColors)
    if (!selected) return null
    return (
        <ScrollView
            style={{ flex: 1 }}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{
                flexGrow: 1,
                paddingHorizontal: 24,
                paddingTop: 36,
                paddingBottom: 24,
                justifyContent: 'flex-start',
            }}>
            <Animated.View
                entering={FadeInUp.duration(250)}
                style={{
                    gap: 24,
                    width: '100%',
                    maxWidth: 520,
                    alignSelf: 'center',
                }}>
                <>
                    <TText size={28} style={{ fontWeight: '600' }}>
                        {t('onboarding.appearance')}
                    </TText>
                    <View style={{ gap: 24 }}>
                        <ThemePreview color={selected}>
                            <ChatAppearancePreview />
                        </ThemePreview>
                        <ThemePalettePicker
                            themes={[...DefaultColorSchemes.schemes, ...customColors]}
                            edgeLength={14}
                            selected={selected}
                            onSelect={onSelect}
                        />
                        <TText color="400">{t('onboarding.appearanceLater')}</TText>
                    </View>
                </>
            </Animated.View>
        </ScrollView>
    )
}
export default AppearanceSetup
