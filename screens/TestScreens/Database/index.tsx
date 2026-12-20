import { useRef, useState } from 'react'

import ThemedButton from '@components/buttons/ThemedButton'
import SettingsPage from '@components/settings/SettingsPage'
import TText from '@components/text/TText'
import Alert from '@components/views/Alert'

import {
    addTestCharacters,
    addTestMessages,
    removeTestCharacters,
    removeTestMessages,
} from './data'

const DatabaseTestScreen = () => {
    const running = useRef(false)
    const [busy, setBusy] = useState(false)
    const [status, setStatus] = useState('No test operation running')

    const progress = (completed: number, total: number) =>
        setStatus(`${completed.toLocaleString()} / ${total.toLocaleString()}`)

    const run = async (operation: () => void | Promise<unknown>) => {
        if (running.current) return
        running.current = true
        setBusy(true)
        setStatus('Starting…')
        try {
            const result = await operation()
            setStatus(typeof result === 'string' ? `Complete: ${result}` : 'Complete')
        } catch (error) {
            setStatus(error instanceof Error ? error.message : String(error))
        } finally {
            running.current = false
            setBusy(false)
        }
    }

    const confirm = (title: string, description: string, operation: () => Promise<unknown>) =>
        Alert.alert({
            title,
            description,
            buttons: [
                { label: 'Add test data', type: 'warning', onPress: () => run(operation) },
                { label: 'Cancel' },
            ],
        })

    return (
        <SettingsPage title="[DEV] Database">
            <TText color="400">
                Test characters use IDs 90000001–90010000. Images take about 211 MiB of storage.
                These controls change your current database.
            </TText>
            <ThemedButton
                label="Add test characters (10,000)"
                disabled={busy}
                onPress={() =>
                    confirm(
                        'Add 10,000 test characters?',
                        'Warning: adds 10,000 AI Bot copies and about 211 MiB of images. This may take a while.',
                        () => addTestCharacters(progress)
                    )
                }
            />
            <ThemedButton
                label="Remove test characters"
                disabled={busy}
                onPress={() => run(() => removeTestCharacters(progress))}
            />
            <TText color="400">
                Adds a separate test chat to the character with the lowest ID. Each message contains
                1,000 letters, alternating User and character replies. Existing chats are unchanged.
            </TText>
            <ThemedButton
                label="Add test messages (10,000)"
                disabled={busy}
                onPress={() =>
                    confirm(
                        'Add 10,000 test messages?',
                        'Creates a test chat for the earliest character, containing about 10 MB of message text.',
                        () => addTestMessages(progress)
                    )
                }
            />
            <ThemedButton
                label="Remove test messages"
                disabled={busy}
                onPress={() => run(removeTestMessages)}
            />
            <TText color="400">{status}</TText>
        </SettingsPage>
    )
}

export default DatabaseTestScreen
