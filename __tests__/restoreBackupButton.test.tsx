import React, { act } from 'react'

import RestoreBackupButton from '../components/backup/RestoreBackupButton'
import Alert from '../components/views/Alert'
import { restoreBackup } from '../lib/backup/actions'
import { getDocumentAsync } from 'expo-document-picker'

jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }))
jest.mock('../lib/backup/actions', () => ({ restoreBackup: jest.fn() }))
jest.mock('../components/views/Alert', () => ({ __esModule: true, default: { alert: jest.fn() } }))
jest.mock('../components/buttons/ThemedButton', () => ({
    __esModule: true,
    default: (props: any) => require('react').createElement('Button', props),
}))
jest.mock('../components/backup/BackupProgressModal', () => ({
    __esModule: true,
    default: (props: any) => require('react').createElement('Progress', props),
}))
const { create } = require('react-test-renderer')
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
beforeEach(() => {
    jest.clearAllMocks()
    jest.mocked(getDocumentAsync).mockResolvedValue({
        canceled: false,
        assets: [{ uri: 'file:///backup.zip', name: 'backup.zip' }],
    } as any)
})

test('choosing a backup requires explicit confirmation before restoring', async () => {
    let renderer: any
    await act(async () => {
        renderer = create(<RestoreBackupButton />)
    })
    await act(async () => {
        await renderer.root.findByType('Button').props.onPress()
    })
    expect(restoreBackup).not.toHaveBeenCalled()
    const confirmation = jest.mocked(Alert.alert).mock.calls[0][0]
    expect(confirmation.description).toBe('settings.backup.replaceWarning')
    await act(async () => {
        await confirmation.buttons[1].onPress?.()
    })
    expect(restoreBackup).toHaveBeenCalledWith('file:///backup.zip', expect.any(Function))
    await act(async () => {
        renderer.unmount()
    })
})

test('a failed restore removes the progress blocker and displays the failure', async () => {
    jest.mocked(restoreBackup).mockRejectedValueOnce(new Error('Damaged backup'))
    let renderer: any
    await act(async () => {
        renderer = create(<RestoreBackupButton />)
    })
    await act(async () => {
        await renderer.root.findByType('Button').props.onPress()
    })
    await act(async () => {
        await jest.mocked(Alert.alert).mock.calls[0][0].buttons[1].onPress?.()
    })
    expect(jest.mocked(Alert.alert).mock.calls.at(-1)?.[0].description).toBe('Damaged backup')
    expect(renderer.root.findByType('Progress').props.activity).toBeUndefined()
    expect(renderer.root.findByType('Button').props.disabled).toBe(false)
    await act(async () => {
        renderer.unmount()
    })
})
