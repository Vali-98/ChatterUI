import { router, useFocusEffect, usePathname, Stack } from 'expo-router'
import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { BackHandler, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

import ThemedButton from '@components/buttons/ThemedButton'
import TText from '@components/text/TText'
import { OnboardingStep, isOnboardingStepComplete, useOnboardingStore } from '@lib/onboarding/store'
import { Theme } from '@lib/theme/ThemeManager'

import Appearance from './Step/Appearance'
import AppMode from './Step/AppMode'
import Complete from './Step/Complete'
import Connection from './Step/Connection'
import Local from './Step/Local'
import Persona from './Step/Persona'
import Welcome from './Step/Welcome'

const pages = {
    [OnboardingStep.Welcome]: Welcome,
    [OnboardingStep.Persona]: Persona,
    [OnboardingStep.AppMode]: AppMode,
    [OnboardingStep.Connection]: Connection,
    [OnboardingStep.Local]: Local,
    [OnboardingStep.Appearance]: Appearance,
    [OnboardingStep.Complete]: Complete,
}

const OnboardingScreen = () => {
    const { t } = useTranslation()
    const pathname = usePathname()
    const { color } = Theme.useTheme()
    const onboarding = useOnboardingStore()
    const { step, error, saving, initialized, initialize, next, back } = onboarding
    const complete = isOnboardingStepComplete(onboarding)
    const Page = pages[step]
    useFocusEffect(
        useCallback(() => {
            initialize()
            const listener = BackHandler.addEventListener('hardwareBackPress', () => {
                if (useOnboardingStore.getState().step === OnboardingStep.Welcome) return false
                back()
                return true
            })
            return () => listener.remove()
        }, [initialize, back])
    )
    const handleNext = async () => {
        await next()
        if (useOnboardingStore.getState().status === 'complete' && pathname !== '/')
            router.replace('/')
    }
    let nextLabel = t('common.actions.next')
    if (step === OnboardingStep.Complete) nextLabel = t('onboarding.finish')
    else if (!complete && (step === OnboardingStep.Connection || step === OnboardingStep.Local))
        nextLabel = t('onboarding.later')
    else if (!complete) nextLabel = t('common.actions.skip')
    return (
        <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1 }}>
            <Stack.Screen options={{ headerShown: false }} />
            {initialized && <Page key={step} />}
            {!!error && (
                <TText style={{ color: color.error._500, paddingHorizontal: 24 }}>{error}</TText>
            )}
            {step !== OnboardingStep.Welcome && (
                <View
                    style={{
                        padding: 20,
                        flexDirection: 'row',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                    }}>
                    {step > OnboardingStep.Persona && (
                        <ThemedButton
                            label={t('common.actions.back', { defaultValue: 'Back' })}
                            variant="tertiary"
                            level="muted"
                            viewStyle={{
                                minHeight: 44,
                                minWidth: 92,
                                paddingHorizontal: 20,
                                justifyContent: 'center',
                            }}
                            labelStyle={{ fontSize: 17 }}
                            onPress={back}
                            disabled={saving}
                        />
                    )}
                    <View style={{ flex: 1 }} />
                    <ThemedButton
                        label={nextLabel}
                        variant={complete ? 'secondary' : 'tertiary'}
                        level={complete ? 'neutral' : 'muted'}
                        viewStyle={{
                            minHeight: 44,
                            minWidth: 108,
                            paddingHorizontal: 20,
                            justifyContent: 'center',
                            borderRadius: 14,
                        }}
                        labelStyle={{ fontSize: 17 }}
                        onPress={handleNext}
                        disabled={saving}
                    />
                </View>
            )}
        </SafeAreaView>
    )
}
export default OnboardingScreen
