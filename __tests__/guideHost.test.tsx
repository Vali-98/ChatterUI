import React, { act } from 'react'
import { create, type ReactTestRenderer } from 'react-test-renderer'

import GuideHost from '../components/guides/GuideHost'
import { useGuideState } from '../lib/guides/state'
import { useGuideStore } from '../lib/guides/store'

let mockFocused = true
const mockSetOptions = jest.fn()
const mockNavigation = { setOptions: mockSetOptions }
jest.mock('expo-router', () => ({
    useIsFocused: () => mockFocused,
    useNavigation: () => mockNavigation,
}))
jest.mock('../lib/storage/mmkv', () => ({
    createMMKVStorage: () => ({ getItem: () => null, setItem: jest.fn(), removeItem: jest.fn() }),
}))
jest.mock('../lib/onboarding/store', () => ({
    useOnboardingStore: (selector: (state: unknown) => unknown) =>
        selector({ status: 'complete', origin: 'fresh' }),
}))
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
jest.mock('../lib/theme/themeManager', () => ({
    Theme: { useTheme: () => ({ color: { text: { _400: '#aaa' } } }) },
}))
jest.mock('../components/buttons/ThemedButton', () => ({
    __esModule: true,
    default: ({ label, ...props }: { label: string }) =>
        require('react').createElement(require('react-native').Pressable, {
            ...props,
            testID: label,
        }),
}))
jest.mock('../components/views/Spotlight', () => ({
    __esModule: true,
    default: ({ controls, ...props }: { controls: React.ReactNode }) =>
        require('react').createElement(
            require('react-native').View,
            { ...props, testID: 'spotlight' },
            controls
        ),
}))

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
let screen: ReactTestRenderer
beforeEach(() => {
    mockFocused = true
    mockSetOptions.mockClear()
    useGuideState.setState({
        active: undefined,
        forced: [],
        targets: {
            'main.characters': { current: null } as never,
            'main.import': { current: null } as never,
            'main.menu': { current: null } as never,
        },
    })
    useGuideStore.setState({ dismissed: {} })
})
afterEach(async () => {
    await act(async () => screen?.unmount())
})
const press = (label: string) =>
    act(async () => {
        const button = screen.root.findAllByProps({ testID: label })[0]
        expect(button.props.disabled).not.toBe(true)
        button.props.onPress()
    })
const finishFade = () =>
    act(async () => screen.root.findAllByProps({ testID: 'spotlight' })[0].props.onCloseComplete())

test('Done keeps the guide active until its exit animation finishes', async () => {
    await act(async () => {
        screen = create(<GuideHost id="main-ui" />)
    })
    expect(mockSetOptions).toHaveBeenCalledWith({ gestureEnabled: false })
    expect(screen.root.findAllByProps({ testID: 'common.actions.back' })).toHaveLength(0)
    await press('common.actions.next')
    await press('common.actions.next')
    await press('common.actions.next')
    await press('common.actions.done')
    expect(screen.root.findAllByProps({ testID: 'spotlight' })[0].props.closing).toBe(true)
    expect(useGuideState.getState().active?.step).toBe(3)
    expect(useGuideStore.getState().dismissed['main-ui']).toBeUndefined()
    await finishFade()
    expect(useGuideState.getState().active).toBeUndefined()
    expect(useGuideStore.getState().dismissed['main-ui']).toBe(true)
    expect(mockSetOptions).toHaveBeenLastCalledWith({ gestureEnabled: true })
})

test('Skip uses the same exit and dismissal path', async () => {
    await act(async () => {
        screen = create(<GuideHost id="main-ui" />)
    })
    await press('guides.skip')
    expect(useGuideStore.getState().dismissed['main-ui']).toBeUndefined()
    await finishFade()
    expect(useGuideStore.getState().dismissed['main-ui']).toBe(true)
    expect(screen.root.findAllByProps({ testID: 'spotlight' })).toHaveLength(0)
})

test('losing focus during closing stops without dismissing and restarts from step one', async () => {
    await act(async () => {
        screen = create(<GuideHost id="main-ui" />)
    })
    await press('common.actions.next')
    await press('guides.skip')
    await act(async () => {
        mockFocused = false
        screen.update(<GuideHost id="main-ui" />)
    })
    expect(useGuideState.getState().active).toBeUndefined()
    expect(useGuideStore.getState().dismissed['main-ui']).toBeUndefined()
    expect(screen.root.findAllByProps({ testID: 'spotlight' })).toHaveLength(0)
    await act(async () => {
        mockFocused = true
        screen.update(<GuideHost id="main-ui" />)
    })
    expect(useGuideState.getState().active?.step).toBe(0)
    expect(screen.root.findAllByProps({ testID: 'spotlight' })[0].props.closing).toBe(false)
})

test('disabling the host releases the guide without marking it dismissed', async () => {
    await act(async () => {
        screen = create(<GuideHost id="main-ui" />)
    })
    await act(async () => screen.update(<GuideHost id="main-ui" enabled={false} />))
    expect(useGuideState.getState().active).toBeUndefined()
    expect(useGuideStore.getState().dismissed['main-ui']).toBeUndefined()
    expect(mockSetOptions).toHaveBeenLastCalledWith({ gestureEnabled: true })
})
