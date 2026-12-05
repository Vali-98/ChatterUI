import { act } from 'react'

import type { GenerationStatus } from '../lib/engine/generation/hooks'
import ChatNotices from '../screens/ChatScreen/ChatNotices'

const mockOpen = jest.fn()
const mockCancelSummary = jest.fn()
const mockCancel = jest.fn()
let mockOperation: GenerationStatus | undefined
const mockSummaries = [
    {
        id: 1,
        status: 'draft',
        notice_dismissed: true,
        source_changed: false,
        error: { reason: 'failed' },
    },
    { id: 2, status: 'accepted', notice_dismissed: true, source_changed: true, error: null },
]
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
jest.mock('../lib/theme/ThemeManager', () => ({
    Theme: { useTheme: () => ({ color: { text: { _400: '#aaa' }, error: { _400: '#f00' } } }) },
}))
jest.mock('../lib/engine/generation/hooks', () => ({ useChatGeneration: () => mockOperation }))
jest.mock('../lib/engine/generation/store', () => ({
    useGenerationQueue: {
        getState: () => ({ cancelSummary: mockCancelSummary, cancel: mockCancel }),
    },
}))
jest.mock('../lib/hooks/liveQuery', () => ({ useLiveQuerySync: () => ({ data: mockSummaries }) }))
jest.mock('../lib/summaries/db', () => ({ summaryList: () => null }))
jest.mock('../lib/summaries/panelState', () => ({
    useSummaryPanelState: (selector: (state: unknown) => unknown) => selector({ open: mockOpen }),
}))
jest.mock('../lib/summaries/settingsStore', () => ({
    useSummarySettingsStore: (selector: (state: unknown) => unknown) =>
        selector({ warnOnSourceChanges: true }),
}))
jest.mock('../components/views/Notice', () => ({
    __esModule: true,
    default: (props: object) =>
        require('react').createElement(require('react-native').View, {
            ...props,
            testID: 'notice',
        }),
    NoticeAction: require('react-native').Pressable,
}))
jest.mock('../components/views/NoticeProgress', () => ({
    __esModule: true,
    default: (props: object) =>
        require('react').createElement(require('react-native').View, {
            ...props,
            testID: 'progress',
        }),
}))
jest.mock('../components/text/TText', () => ({
    __esModule: true,
    default: require('react-native').Text,
}))
jest.mock('../components/buttons/IconButton', () =>
    jest.requireMock('../components/buttons/ThemedButton')
)
jest.mock('../components/buttons/ThemedButton', () => ({
    __esModule: true,
    default: require('react-native').Pressable,
}))
jest.mock('../components/views/ThemedSpinner', () => ({
    __esModule: true,
    default: require('react-native').View,
}))
const { create } = require('react-test-renderer')
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

beforeEach(() => {
    jest.clearAllMocks()
    mockOperation = undefined
})

test('summary issues retain their severity and open on press without individual dismissal controls', async () => {
    let screen: ReturnType<typeof create>
    await act(async () => {
        screen = create(<ChatNotices chatId={7} />)
    })
    expect(mockOpen).not.toHaveBeenCalled()
    const notices = screen.root
        .findAllByProps({ testID: 'notice' })
        .filter((node: { type: unknown }) => typeof node.type === 'string')
    expect(notices.map((notice: { props: { variant: string } }) => notice.props.variant)).toEqual([
        'error',
        'warning',
    ])
    expect(notices.every((notice: { props: { actions?: unknown } }) => !notice.props.actions)).toBe(
        true
    )
    await act(async () => notices[0].props.onPress())
    expect(mockOpen).toHaveBeenCalledWith(7, 1)
    await act(async () => screen.unmount())
})

test('an active summary shows progress instead of an unfinished warning and cancels only that summary', async () => {
    mockOperation = {
        chatId: 7,
        stage: 'summarizing',
        summaryId: 1,
        controller: new AbortController(),
        summaryController: new AbortController(),
    }
    let screen: ReturnType<typeof create>
    await act(async () => {
        screen = create(<ChatNotices chatId={7} />)
    })
    const progress = screen.root.findAllByProps({ testID: 'progress' })[0]
    expect(progress.props.label).toBe('summary.tasks.running.summary')
    const notices = screen.root
        .findAllByProps({ testID: 'notice' })
        .filter((node: { type: unknown }) => typeof node.type === 'string')
    expect(notices).toHaveLength(1)
    expect(notices[0].props.variant).toBe('warning')
    await act(async () => progress.props.actions.props.onPress())
    expect(mockCancelSummary).toHaveBeenCalledWith(7)
    expect(mockCancel).not.toHaveBeenCalled()
    await act(async () => screen.unmount())
})
