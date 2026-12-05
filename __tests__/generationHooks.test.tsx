import { act } from 'react'

import {
    useCanStartGeneration,
    useChatGenerating,
    useChatGeneration,
    useSwipeGeneration,
} from '../lib/engine/generation/hooks'
import { useGenerationQueue, type Generation } from '../lib/engine/generation/store'
import { useLocalModelResourceState } from '../lib/engine/Local/operations'
import { useAppModeStore } from '../lib/state/AppMode'
import { acquireChatLease, releaseChatLease, useChatAccessState } from '../lib/state/chat/access'

let mockConcurrent = true
jest.mock('react-native-mmkv', () => ({ useMMKVBoolean: () => [mockConcurrent] }))
jest.mock('../lib/storage/MMKV', () => ({ mmkv: { getBoolean: () => mockConcurrent } }))
jest.mock('../lib/state/AppMode', () => ({
    useAppModeStore: require('zustand').create(() => ({ appMode: 'remote' })),
}))

const { create } = require('react-test-renderer')
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

beforeEach(() => {
    mockConcurrent = true
    useGenerationQueue.setState({ generations: {} })
    useChatAccessState.setState({ leases: {} })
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
            operation = useGenerationQueue.getState().reserve(1)!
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

test('availability respects chat locks, concurrency and local model operations', async () => {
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
    let token!: symbol
    await act(async () => {
        token = acquireChatLease(1)
    })
    expect(available).toEqual({ 1: false, 2: true })
    await act(async () => releaseChatLease(1, token))
    expect(available[1]).toBe(true)
    let operation!: Generation
    await act(async () => {
        operation = useGenerationQueue.getState().reserve(1)!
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
        operation = useGenerationQueue.getState().reserve(1)!
    })
    expect(available).toEqual({ 1: false, 2: false })
    expect(useGenerationQueue.getState().reserve(2)).toBeUndefined()
    await act(async () => useGenerationQueue.getState().finish(operation))
    await act(async () => useLocalModelResourceState.setState({ operations: 1 }))
    expect(available).toEqual({ 1: false, 2: false })
    expect(useGenerationQueue.getState().reserve(2)).toBeUndefined()
    await act(async () => useLocalModelResourceState.setState({ operations: 0 }))
    expect(available).toEqual({ 1: true, 2: true })
    await act(async () => screen.unmount())
})

test('notice status consumers do not rerender for each streamed token', async () => {
    const operation = useGenerationQueue.getState().reserve(1)!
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
