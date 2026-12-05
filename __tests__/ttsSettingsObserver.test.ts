import * as Speech from 'expo-speech'

import { useChatState } from '../lib/state/chat/state'
import { appendTTSText, finishTTSSource, startTTSSession, stopTTS } from '../lib/tts/player'
import { observeTTSSettings } from '../lib/tts/settingsObserver'
import { useTTSSettingsStore } from '../lib/tts/settingsStore'
import { useTTSState } from '../lib/tts/state'

jest.mock('expo-speech', () => ({
    speak: jest.fn(),
    stop: jest.fn(async () => {}),
    maxSpeechInputLength: 1000,
}))
jest.mock('i18next', () => ({ t: (key: string) => key }))
jest.mock('../lib/state/Logger', () => ({
    Logger: { errorToast: jest.fn(), warnToast: jest.fn(), stackTrace: jest.fn() },
}))
jest.mock('../lib/storage/MMKV', () => ({
    createMMKVStorage: () => ({ getItem: () => null, setItem: jest.fn(), removeItem: jest.fn() }),
}))
jest.mock('../lib/state/chat', () => ({
    Chats: {
        useChatState: require('../lib/state/chat/state').useChatState,
        db: {
            query: {
                swipe: (id: number) => ({ id, entry_id: id + 10 }),
                swipeContext: () => ({ character_name: 'Character' }),
            },
        },
    },
}))
const tick = async () => {
    for (let i = 0; i < 15; i++) await Promise.resolve()
}
let unsubscribe: () => void
beforeEach(async () => {
    await stopTTS()
    jest.clearAllMocks()
    useChatState.getState().setChat(1)
    useTTSSettingsStore.setState({
        enabled: true,
        auto: false,
        liveTTS: true,
        voice: { identifier: 'voice', language: 'en-US' } as Speech.Voice,
    })
    unsubscribe = observeTTSSettings()
})
afterEach(async () => {
    unsubscribe()
    await stopTTS()
})

test('disabling speech stops an active player', async () => {
    const id = startTTSSession({ kind: 'manual', chatId: 1 }, { automatic: false })!
    appendTTSText(id, 'Speaking now. ')
    await tick()
    useTTSSettingsStore.getState().setEnabled(false)
    await tick()
    expect(useTTSState.getState().session).toBeUndefined()
    expect(Speech.stop).toHaveBeenCalled()
})

test('turning off keep-open closes a completed player', async () => {
    useTTSSettingsStore.setState({ keepPlayerOpen: true })
    const id = startTTSSession({ kind: 'manual', chatId: 1 }, { automatic: false })!
    appendTTSText(id, 'Done. ')
    finishTTSSource(id)
    await tick()
    jest.mocked(Speech.speak).mock.calls.at(-1)![1]!.onDone!()
    expect(useTTSState.getState().session?.status).toBe('finished')
    useTTSSettingsStore.setState({ keepPlayerOpen: false })
    await tick()
    expect(useTTSState.getState().session).toBeUndefined()
})
