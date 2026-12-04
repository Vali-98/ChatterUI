import { useTranslation } from 'react-i18next'
import { View } from 'react-native'
import Animated, { FadeInUp } from 'react-native-reanimated'

import TText from '@components/text/TText'

const Complete = () => {
    const { t } = useTranslation()
    return (
        <View
            style={{
                flex: 1,
                paddingHorizontal: 24,
                paddingTop: 36,
                paddingBottom: 24,
                justifyContent: 'center',
            }}>
            <Animated.View
                entering={FadeInUp.duration(250)}
                style={{
                    gap: 24,
                    width: '100%',
                    maxWidth: 520,
                    alignSelf: 'center',
                }}>
                <TText size={28} style={{ fontWeight: '600', textAlign: 'center' }}>
                    {t('onboarding.ready')}
                </TText>
                <TText color="400" style={{ textAlign: 'center' }}>
                    {t('onboarding.readyDescription')}
                </TText>
            </Animated.View>
        </View>
    )
}
export default Complete
