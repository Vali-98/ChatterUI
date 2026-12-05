import { enforceTTSPlaybackScope, stopTTS } from './player'
import { useTTSSettingsStore } from './settingsStore'
import { useTTSState } from './state'

const createSettingsObserver = () => {
    const unsubscribeSettings = useTTSSettingsStore.subscribe((settings, previous) => {
        if (previous.enabled && !settings.enabled) stopTTS()
        if (previous.globalPlayer && !settings.globalPlayer) enforceTTSPlaybackScope()
        if (
            previous.keepPlayerOpen &&
            !settings.keepPlayerOpen &&
            useTTSState.getState().session?.status === 'finished'
        )
            stopTTS()
    })
    return unsubscribeSettings
}

let observers = 0
let stopObserving: (() => void) | undefined
export const observeTTSSettings = () => {
    observers++
    stopObserving ??= createSettingsObserver()
    let released = false
    return () => {
        if (released) return
        released = true
        if (--observers === 0) {
            stopObserving?.()
            stopObserving = undefined
        }
    }
}
