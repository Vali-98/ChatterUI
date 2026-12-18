import { act } from 'react'

import {
    useCanStartGeneration,
    useCharacterGenerating,
    useChatGenerating,
    useChatGeneration,
    useSwipeGeneration,
} from '../lib/engine/generation/hooks'
import { useGenerationQueue, type Generation } from '../lib/engine/generation/store'
import { useLocalModelResourceState } from '../lib/engine/local/operations'
import { useAppModeStore } from '../lib/state/appMode'

let mockConcurrent = true
jest.mock('react-native-mmkv', () => ({ useMMKVBoolean: () => [mockConcurrent] }))
jest.mock('../lib/state/chat', () => ({
    Chats: { db: { query: { chatRow: (id: number) => ({ character_id: id === 1 ? 10 : 20 }) } } },
}))
jest.mock('../lib/storage/mmkv', () => ({ mmkv: { getBoolean: () => mockConcurrent } }))
jest.mock('../lib/state/appMode', () => ({
    useAppModeStore: require('zustand').create(() => ({ appMode: 'remote' })),
}))

const { create } = require('react-test-renderer')
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

beforeEach(() => {
    mockConcurrent = true
    useGenerationQueue.setState({ generations: {} })
    useLocalModelResourceState.setState({ operations: 0 })
    useAppModeStore.setState({ appMode: 'remote' })
})

test('reply controls stay locked through title generation and release after each operation', async () => {
    let available = false
    let generating = false
    let text: string | undefined
    const Consumer = () => {
        available = useCanStartGeneration(1)
        generating = useChatGenerating(1)
        text = useSwipeGeneration(10)?.text
        return null
    }
    let screen: ReturnType<typeof create>
    await act(async () => {
        screen = create(<Consumer />)
    })
    expect(available).toBe(true)
    for (let index = 0; index < 2; index++) {
        let operation!: Generation
        await act(async () => {
            operation = useGenerationQueue.getState().start(1)!
            useGenerationQueue.getState().update(operation, {
                swipeId: 10,
                stage: 'generating',
                text: 'Reply',
            })
        })
        expect(available).toBe(false)
        expect(generating).toBe(true)
        expect(text).toBe('Reply')
        await act(async () => {
            useGenerationQueue.getState().update(operation, { stage: 'title' })
        })
        expect(available).toBe(false)
        expect(text).toBe('Reply')
        await act(async () => useGenerationQueue.getState().finish(operation))
        expect(available).toBe(true)
        expect(generating).toBe(false)
        expect(text).toBeUndefined()
    }
    await act(async () => screen.unmount())
})

test('availability respects active chats, concurrency and local model operations', async () => {
    const available: Record<number, boolean> = {}
    const Consumer = () => {
        available[1] = useCanStartGeneration(1)
        available[2] = useCanStartGeneration(2)
        return null
    }
    let screen: ReturnType<typeof create>
    await act(async () => {
        screen = create(<Consumer />)
    })
    let operation!: Generation
    await act(async () => {
        operation = useGenerationQueue.getState().start(1)!
    })
    expect(available).toEqual({ 1: false, 2: true })
    mockConcurrent = false
    await act(async () => screen.update(<Consumer />))
    expect(available).toEqual({ 1: false, 2: false })
    await act(async () => useGenerationQueue.getState().finish(operation))
    expect(available).toEqual({ 1: true, 2: true })
    await act(async () => useAppModeStore.setState({ appMode: 'local' }))
    expect(available).toEqual({ 1: true, 2: true })
    mockConcurrent = true
    await act(async () => {
        operation = useGenerationQueue.getState().start(1)!
    })
    expect(available).toEqual({ 1: false, 2: false })
    expect(useGenerationQueue.getState().start(2)).toBeUndefined()
    await act(async () => useGenerationQueue.getState().finish(operation))
    await act(async () => useLocalModelResourceState.setState({ operations: 1 }))
    expect(available).toEqual({ 1: false, 2: false })
    expect(useGenerationQueue.getState().start(2)).toBeUndefined()
    await act(async () => useLocalModelResourceState.setState({ operations: 0 }))
    expect(available).toEqual({ 1: true, 2: true })
    await act(async () => screen.unmount())
})

test('notice status consumers do not rerender for each streamed token', async () => {
    const operation = useGenerationQueue.getState().start(1)!
    let renders = 0
    let stage: string | undefined
    const Consumer = () => {
        stage = useChatGeneration(1)?.stage
        renders++
        return null
    }
    let screen: ReturnType<typeof create>
    await act(async () => {
        screen = create(<Consumer />)
    })
    const before = renders
    await act(async () => {
        useGenerationQueue.getState().update(operation, { text: 'One' })
        useGenerationQueue.getState().update(operation, { text: 'One two' })
    })
    expect(renders).toBe(before)
    await act(async () => {
        useGenerationQueue.getState().update(operation, { stage: 'summarizing' })
    })
    expect(stage).toBe('summarizing')
    await act(async () => screen.unmount())
})

test('character deletion availability follows its own chats without rerendering for tokens', async () => {
    let first = false
    let second = false
    let renders = 0
    const Consumer = () => {
        first = useCharacterGenerating(10)
        second = useCharacterGenerating(20)
        renders++
        return null
    }
    let screen: ReturnType<typeof create>
    await act(async () => {
        screen = create(<Consumer />)
    })
    let operation!: Generation
    await act(async () => {
        operation = useGenerationQueue.getState().start(1)!
    })
    expect(first).toBe(true)
    expect(second).toBe(false)
    const before = renders
    await act(async () => useGenerationQueue.getState().update(operation, { text: 'Token' }))
    expect(renders).toBe(before)
    await act(async () => useGenerationQueue.getState().finish(operation))
    expect(first).toBe(false)
    await act(async () => screen.unmount())
})
