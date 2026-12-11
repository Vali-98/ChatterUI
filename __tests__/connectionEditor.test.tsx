import { act, createRef } from 'react'

import type { BottomSheetRefFunctions } from '../components/views/BottomSheet'
import type { Connection } from '../lib/engine/API/connectionStore'
import ConnectionEditor from '../screens/ConnectionsManagerScreen/ConnectionEditor'

jest.mock('../components/views/BottomSheet', () => ({
    __esModule: true,
    default: ({ ref: _ref, ...props }: any) =>
        require('react').createElement('Sheet', props, props.children),
}))
jest.mock('../components/views/BottomSheetControls', () => ({
    __esModule: true,
    default: (props: any) => require('react').createElement('Controls', props, props.children),
    BottomSheetButton: (props: any) => require('react').createElement('Button', props),
}))
jest.mock('../components/input/ThemedTextInput', () => ({
    __esModule: true,
    default: (props: any) => require('react').createElement('Input', props),
}))
jest.mock('../components/input/DropdownSheet', () => ({
    __esModule: true,
    default: (props: any) => require('react').createElement('Dropdown', props),
}))
jest.mock('../components/input/MultiDropdownSheet', () => ({
    __esModule: true,
    default: () => null,
}))
jest.mock('../components/views/Alert', () => ({ __esModule: true, default: { alert: jest.fn() } }))
jest.mock('../lib/state/Logger', () => ({ Logger: { errorToast: jest.fn() } }))
jest.mock('../lib/theme/ThemeManager', () => ({
    Theme: {
        useTheme: () => ({
            color: {
                text: { _100: '#fff', _400: '#aaa' },
                primary: { _500: '#85f' },
                error: { _400: '#f00' },
            },
            fontSize: { s: 12, xl2: 20 },
            spacing: { s: 4 },
        }),
    },
}))
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
jest.mock('../lib/engine/API/connectionStore', () => {
    const template = {
        name: 'Test',
        features: { useModel: true, useKey: true },
        ui: { editableModelPath: true },
        request: { authHeader: 'Authorization', authPrefix: 'Bearer ' },
        model: { modelListParser: 'data', nameParser: 'id' },
    }
    const store = { getTemplates: () => [template], preferences: { showCustomFields: false } }
    return { useConnectionStore: (select: any) => select(store) }
})

const { create } = require('react-test-renderer')
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
const originalFetch = global.fetch
const fetchMock = jest.fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
const connection = {
    id: 1,
    configName: 'Test',
    friendlyName: 'Test connection',
    key: 'old',
    modelEndpoint: 'https://example.com/models',
} as Connection
let screen: ReturnType<typeof create>
const reply = (models: unknown[], status = 200) =>
    ({ ok: status === 200, status, json: async () => ({ data: models }) }) as Response
const input = (label: string) =>
    screen.root.findAllByType('Input').find((node: any) => node.props.label === label)
const advance = async () =>
    act(async () => {
        await jest.advanceTimersByTimeAsync(300)
    })

beforeEach(() => {
    jest.useFakeTimers()
    fetchMock.mockReset()
    global.fetch = fetchMock
    act(() => {
        screen = create(
            <ConnectionEditor
                ref={createRef<BottomSheetRefFunctions>()}
                originalValues={connection}
            />
        )
    })
})
afterEach(() => {
    act(() => screen.unmount())
    jest.useRealTimers()
    global.fetch = originalFetch
})

test('hidden editors make no requests; opening fetches once and unrelated edits do not refetch', async () => {
    fetchMock.mockResolvedValue(reply([{ id: 'model' }]))
    await advance()
    expect(fetchMock).not.toHaveBeenCalled()
    act(() => screen.root.findByType('Sheet').props.onOpen())
    await advance()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(screen.root.findByType('Dropdown').props.data).toEqual([{ id: 'model' }])
    expect(screen.root.findByType('Dropdown').props.disabled).toBe(false)
    act(() => input('connections.editor.friendlyName').props.onChangeText('Renamed'))
    await advance()
    expect(fetchMock).toHaveBeenCalledTimes(1)
})

test('key edits clear old models, send updated credentials and ignore superseded responses', async () => {
    let resolveOld!: (response: Response) => void
    fetchMock.mockImplementationOnce(
        () =>
            new Promise((resolve) => {
                resolveOld = resolve
            })
    )
    fetchMock.mockResolvedValue(reply([{ id: 'new-model' }]))
    act(() => screen.root.findByType('Sheet').props.onOpen())
    await advance()
    const oldSignal = fetchMock.mock.calls[0][1]?.signal
    act(() => input('connections.editor.apiKey').props.onChangeText('new'))
    expect(oldSignal?.aborted).toBe(true)
    expect(screen.root.findByType('Dropdown').props.data).toEqual([])
    await advance()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fetchMock.mock.calls[1][1]?.headers).toEqual({ Authorization: 'Bearer new' })
    await act(async () => {
        resolveOld(reply([{ id: 'old-model' }]))
    })
    expect(screen.root.findByType('Dropdown').props.data).toEqual([{ id: 'new-model' }])
})

test('closing cancels pending checks and failed requests leave an empty disabled model list', async () => {
    fetchMock.mockResolvedValue(reply([], 401))
    act(() => screen.root.findByType('Sheet').props.onOpen())
    act(() => screen.root.findByType('Sheet').props.onClose())
    await advance()
    expect(fetchMock).not.toHaveBeenCalled()
    act(() => screen.root.findByType('Sheet').props.onOpen())
    await advance()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(screen.root.findByType('Dropdown').props.data).toEqual([])
    expect(screen.root.findByType('Dropdown').props.disabled).toBe(true)
    expect(JSON.stringify(screen.toJSON())).toContain('connections.models.failed')
})
