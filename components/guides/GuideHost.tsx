import { useIsFocused, useNavigation } from 'expo-router'
import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { BackHandler, Keyboard, View } from 'react-native'

import ThemedButton from '@components/buttons/ThemedButton'
import Spotlight from '@components/views/Spotlight'
import { guides, type GuideId, type GuideStep, type GuideTargetId } from '@lib/guides/definitions'
import { useGuideState } from '@lib/guides/state'
import { useOnboardingStore } from '@lib/onboarding/store'
import { Theme } from '@lib/theme/themeManager'

const GuideHost = ({ id, enabled = true }: { id: GuideId; enabled?: boolean }) => {
    const focused = useIsFocused()
    const status = useOnboardingStore((state) => state.status)
    const origin = useOnboardingStore((state) => state.origin)
    const active = useGuideState((state) => state.active)
    const start = useGuideState((state) => state.start)
    const stop = useGuideState((state) => state.stop)
    const forced = useGuideState((state) => state.forced)
    useEffect(() => () => stop(id), [focused, enabled, id, stop])
    useEffect(() => {
        if (!focused || !enabled) {
            stop(id)
            return
        }
        if (!active) start(id, { origin, onboardingComplete: status === 'complete' })
    }, [focused, enabled, active, id, origin, status, start, stop, forced])
    if (!focused || !enabled || active?.id !== id) return null
    return <GuideOverlay key={id} id={id} stepIndex={active.step} />
}

// Local closing state belongs to this mounted guide and resets when it leaves the screen.
const GuideOverlay = ({ id, stepIndex }: { id: GuideId; stepIndex: number }) => {
    const { t } = useTranslation()
    const { color } = Theme.useTheme()
    const navigation = useNavigation()
    const [closing, setClosing] = useState(false)
    const targets = useGuideState((state) => state.targets)
    const next = useGuideState((state) => state.next)
    const back = useGuideState((state) => state.back)
    const dismiss = useGuideState((state) => state.dismiss)
    useEffect(() => {
        Keyboard.dismiss()
        navigation.setOptions({ gestureEnabled: false })
        const subscription = BackHandler.addEventListener('hardwareBackPress', () => true)
        return () => {
            subscription.remove()
            navigation.setOptions({ gestureEnabled: true })
        }
    }, [navigation])
    const finish = useCallback(() => {
        dismiss(id)
    }, [dismiss, id])
    const definition = guides[id]
    const step: GuideStep = definition.steps[stepIndex]
    const target = step.target ? targets[step.target as GuideTargetId] : undefined
    const last = stepIndex === definition.steps.length - 1
    return (
        <Spotlight
            portalName={`guide-${id}`}
            visible
            closing={closing}
            onCloseComplete={finish}
            targetRef={target}
            centered={!step.target}
            description={t(step.description)}
            placement={step.placement}
            gap={step.gap}
            allowOverlap={step.allowOverlap}
            onDismiss={() => setClosing(true)}
            blockInteraction
            progress={{ index: stepIndex, count: definition.steps.length }}
            controls={
                <View
                    pointerEvents={closing ? 'none' : 'auto'}
                    style={{
                        flexDirection: 'row',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 8,
                    }}>
                    <ThemedButton
                        variant="tertiary"
                        label={t('guides.skip')}
                        onPress={() => setClosing(true)}
                        labelStyle={{ color: color.text._400 }}
                    />
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                        {stepIndex > 0 && (
                            <ThemedButton
                                variant="tertiary"
                                label={t('common.actions.back', { defaultValue: 'Back' })}
                                onPress={back}
                            />
                        )}
                        <ThemedButton
                            variant="secondary"
                            label={t(last ? 'common.actions.done' : 'common.actions.next')}
                            disabled={!!step.target && !target}
                            onPress={last ? () => setClosing(true) : next}
                        />
                    </View>
                </View>
            }
        />
    )
}
export default GuideHost
