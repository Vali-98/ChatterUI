import {
    continueResponse,
    generateChatSummary,
    continueChatSummary,
    regenerateChatSummary,
    regenerateResponse,
    submitMessage,
} from '../lib/engine/generation/action'
import { generateCompletion } from '../lib/engine/generation/flow/completion'
import { useGenerationQueue } from '../lib/engine/generation/store'
import { Characters } from '../lib/state/characters'
import { Chats } from '../lib/state/chat'
import { Logger } from '../lib/state/logger'

jest.mock('../lib/background/service', () => ({
    runBackgroundTask: (run: () => Promise<void>) => run(),
}))
jest.mock('../lib/engine/generation/flow/completion', () => ({
    generateCompletion: jest.fn(async () => {}),
}))
jest.mock('../lib/engine/generation/flow/summary', () => ({}))
jest.mock('../lib/engine/generation/flow/title', () => ({}))
jest.mock('../lib/engine/generation/fields', () => ({ obtainFields: async () => ({}) }))
jest.mock('../lib/state/appMode', () => ({
    useAppModeStore: { getState: () => ({ appMode: 'remote' }) },
}))
jest.mock('../lib/state/characters', () => ({
    Characters: { db: { live: { card: jest.fn() } }, useUserStore: { getState: jest.fn() } },
}))
jest.mock('../lib/state/chat', () => ({
    Chats: {
        actions: { createTurn: jest.fn() },
        db: {
            query: {
                chatRow: jest.fn(),
                swipe: jest.fn(),
                swipeContext: jest.fn(),
                reasoning: jest.fn(),
            },
        },
    },
}))
jest.mock('../lib/state/logger', () => ({ Logger: { errorToast: jest.fn() } }))
jest.mock('../lib/storage/mmkv', () => ({ mmkv: { getBoolean: () => false } }))

beforeEach(() => {
    jest.clearAllMocks()
    useGenerationQueue.setState({ generations: {} })
    jest.mocked(Chats.db.query.chatRow).mockReturnValue({ character_id: 1 } as never)
    jest.mocked(Chats.db.query.swipeContext).mockReturnValue({ chat_id: 1 } as never)
    jest.mocked(Chats.db.query.swipe).mockReturnValue({
        id: 10,
        swipe: 'Latest saved response',
        reset_length: 4,
    } as never)
    jest.mocked(Chats.db.query.reasoning).mockReturnValue({
        content: 'Latest reasoning',
        reset_length: 3,
    } as never)
    jest.mocked(Characters.db.live.card).mockReturnValue({ sync: () => ({ name: 'Bot' }) } as never)
    jest.mocked(Characters.useUserStore.getState).mockReturnValue({
        card: { name: 'User' },
    } as never)
})

test('continue and regenerate read current swipe data rather than stale UI objects', async () => {
    continueResponse({ id: 10, swipe: 'Old' } as never)
    await Promise.resolve()
    expect(generateCompletion).toHaveBeenCalledWith(
        expect.anything(),
        expect.anything(),
        expect.objectContaining({
            swipeId: 10,
            start: { text: 21, reasoning: 16 },
        })
    )
    useGenerationQueue.getState().finish(useGenerationQueue.getState().generations[1])
    regenerateResponse({ id: 10, reset_length: 1 } as never)
    await Promise.resolve()
    expect(generateCompletion).toHaveBeenLastCalledWith(
        expect.anything(),
        expect.anything(),
        expect.objectContaining({
            swipeId: 10,
            start: { text: 4, reasoning: 3 },
        })
    )
})

test('send starts generation state before creating its turn and passes attachment ownership to chat actions', async () => {
    jest.mocked(Chats.actions.createTurn).mockImplementationOnce(async (_chatId, input) => {
        expect(useGenerationQueue.getState().generations[1]).toBeDefined()
        expect(input.attachmentUris).toEqual(['file:///audio.wav'])
        return { swipes: [{ id: 10, active: true }] } as never
    })
    expect(await submitMessage(1, { text: 'Hello', attachmentUris: ['file:///audio.wav'] })).toBe(
        true
    )
    expect(generateCompletion).toHaveBeenCalledWith(expect.anything(), expect.anything(), {
        swipeId: 10,
        start: { text: 0, reasoning: 0 },
    })
})

test('turn creation failure never starts generation and clears generation state', async () => {
    jest.mocked(Chats.actions.createTurn).mockRejectedValueOnce(new Error('Copy failed'))
    expect(await submitMessage(1, { text: 'Hello' })).toBe(false)
    expect(generateCompletion).not.toHaveBeenCalled()
    expect(useGenerationQueue.getState().generations).toEqual({})
    expect(Logger.errorToast).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({ message: 'Copy failed' })
    )
})

test('request failure shows an error and releases the chat', async () => {
    const error = new Error('Request failed')
    jest.mocked(generateCompletion).mockRejectedValueOnce(error)
    jest.mocked(Chats.actions.createTurn).mockResolvedValueOnce({
        swipes: [{ id: 10, active: true }],
    } as never)
    expect(await submitMessage(1, { text: 'Hello' })).toBe(true)
    await new Promise<void>((resolve) => setImmediate(resolve))
    expect(Logger.errorToast).toHaveBeenCalledWith(expect.any(String), error)
    expect(useGenerationQueue.getState().generations).toEqual({})
})

test('summary actions cannot start while their chat already has a generation', () => {
    const operation = useGenerationQueue.getState().start(1)!
    expect(generateChatSummary(1)).toBe(false)
    expect(continueChatSummary(1, 2)).toBe(false)
    expect(regenerateChatSummary(1, 2)).toBe(false)
    expect(useGenerationQueue.getState().generations[1]).toBe(operation)
    useGenerationQueue.getState().finish(operation)
})

test('a second send is rejected while the first turn is still being prepared', async () => {
    let finishPreparation!: () => void
    const preparing = new Promise<void>((resolve) => {
        finishPreparation = resolve
    })
    jest.mocked(Chats.actions.createTurn).mockImplementationOnce(async () => {
        await preparing
        return { swipes: [{ id: 10, active: true }] } as never
    })
    const first = submitMessage(1, { text: 'First' })
    expect(await submitMessage(1, { text: 'Second' })).toBe(false)
    expect(Chats.actions.createTurn).toHaveBeenCalledTimes(1)
    finishPreparation()
    expect(await first).toBe(true)
    await new Promise<void>((resolve) => setImmediate(resolve))
    expect(useGenerationQueue.getState().generations).toEqual({})
})
