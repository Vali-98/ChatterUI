import { useTranslation } from 'react-i18next'
import { ScrollView } from 'react-native'
import { KeyboardAvoidingView } from 'react-native-keyboard-controller'
import Animated, { FadeInUp } from 'react-native-reanimated'

import TText from '@components/text/TText'
import { isOnboardingStepComplete, useOnboardingStore } from '@lib/onboarding/store'

import ConnectionSetup from './ConnectionSetup'

const Connection = () => {
    const { t } = useTranslation()
    const onboarding = useOnboardingStore()
    const ready = isOnboardingStepComplete(onboarding)
    return (
        <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
            <ScrollView
                style={{ flex: 1 }}
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={{
                    flexGrow: 1,
                    paddingHorizontal: 24,
                    paddingTop: 36,
                    paddingBottom: 24,
                    justifyContent: ready ? 'center' : 'flex-start',
                }}>
                <Animated.View
                    entering={FadeInUp.duration(250)}
                    style={{
                        gap: 24,
                        width: '100%',
                        maxWidth: 520,
                        alignSelf: 'center',
                    }}>
                    {!ready && (
                        <TText size={28} style={{ fontWeight: '600' }}>
                            {t('onboarding.remoteSetup')}
                        </TText>
                    )}
                    <ConnectionSetup
                        value={onboarding.connection}
                        onChange={onboarding.setConnection}
                    />
                </Animated.View>
            </ScrollView>
        </KeyboardAvoidingView>
    )
}
export default Connection
