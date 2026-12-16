import { randomUUID } from 'expo-crypto'

import { Tokenizer } from '../lib/engine/tokenizer'
import { Characters } from '../lib/state/characters'
import { buildBlankCharacterCard } from '../lib/state/characters/schema'
import type { CharacterCard } from '../lib/state/characters/types'
import { useChatAccessState } from '../lib/state/chat/access'
import {
    countMessageTokens,
    createChat,
    createMessage,
    createTurn,
    deleteChat,
    deleteMessage,
    duplicateChat,
    exportChat,
    importChat,
    loadChat,
    updateSwipe,
    editSwipe,
    editMessage,
} from '../lib/state/chat/actions'
import { db } from '../lib/state/chat/db'
import { useChatState } from '../lib/state/chat/state'
import type { Chat } from '../lib/state/chat/types'
import { Logger } from '../lib/state/logger'
import { mmkv } from '../lib/storage/mmkv'
import { FileOperations } from '../lib/utils/file'

jest.mock('../lib/queries/databaseQuery', () => ({ publishDatabaseChanges: jest.fn() }))
jest.mock('react-native-background-actions', () => ({
    __esModule: true,
    default: { start: jest.fn(), stop: jest.fn() },
}))
jest.mock('mime/lite', () => ({
    __esModule: true,
    default: {
        getType: (name: string) =>
            name.endsWith('.png') ? 'image/png' : name.endsWith('.mp3') ? 'audio/mpeg' : null,
    },
}))
jest.mock('expo-crypto', () => ({ randomUUID: jest.fn() }))
jest.mock('i18next', () => ({ t: (key: string) => key }))
jest.mock('../lib/engine/tokenizer', () => ({ Tokenizer: { getTokenizer: jest.fn() } }))
jest.mock('../lib/state/characters', () => ({
    Characters: {
        db: { query: { card: jest.fn(), cardRow: jest.fn() } },
        useUserStore: { getState: jest.fn() },
    },
}))
jest.mock('../lib/state/logger', () => ({
    Logger: {
        info: jest.fn(),
        infoToast: jest.fn(),
        warn: jest.fn(),
        errorToast: jest.fn(),
    },
}))
jest.mock('../lib/state/macros', () => ({
    getActiveMacros: () => ({ char: 'Selected elsewhere', user: 'User' }),
    replaceMacros: jest.requireActual('../lib/utils/macros').applyMacros,
}))
jest.mock('../lib/utils/textFormat', () => ({ convertToFormatInstruct: (text: string) => text }))
jest.mock('../lib/storage/mmkv', () => ({ mmkv: { getBoolean: jest.fn() } }))
jest.mock('../lib/utils/file', () => ({
    FileOperations: {
        copyFile: jest.fn(),
        deleteFile: jest.fn(),
        fileInfo: jest.fn(),
        saveStringToDownload: jest.fn(),
    },
}))
jest.mock('../lib/constants/directories', () => ({
    AppDirectory: { Attachments: '/attachments/' },
}))
jest.mock('../lib/state/chat/notifications', () => ({ notifyGenerationComplete: jest.fn() }))
jest.mock('../lib/state/chat/db', () => ({
    db: {
        query: {
            chatMetadata: jest.fn(),
            chatCopy: jest.fn(),
            swipe: jest.fn(),
            swipeContext: jest.fn(),
            chatAttachments: jest.fn(),
            messageAttachments: jest.fn(),
        },
        create: { chat: jest.fn(), message: jest.fn(), swipe: jest.fn(), turn: jest.fn() },
        update: { swipe: jest.fn(), message: jest.fn() },
        delete: { chat: jest.fn(), message: jest.fn() },
    },
}))

const createSource = (): Chat => ({
    id: 10,
    character_id: 1,
    user_id: 2,
    name: 'Original',
    create_date: new Date(100000),
    last_modified: 200000,
    scroll_offset: 0,
    messages: [
        {
            id: 20,
            chat_id: 10,
            name: 'Character',
            is_user: false,
            order: 0,
            swipe_id: 0,
            swipes: [false, true].map((active, index) => ({
                id: 30 + index,
                entry_id: 20,
                active: active,
                swipe: active ? 'chosen' : 'inactive',
                send_date: new Date(100000),
                gen_started: new Date(100000),
                gen_finished: new Date(100000),
                token_length: null,
                reset_length: null,
                timings: null,
            })),
            attachments: [
                {
                    id: 40,
                    chat_entry_id: 20,
                    uri: '/original/image.png',
                    name: 'image.png',
                    type: 'image',
                    mime_type: 'image/png',
                    size: 12,
                },
            ],
        },
    ],
})

const tokenizer = jest.fn<Promise<number>, [string, string[]?]>()
const userSelection = {
    id: 2,
    card: undefined,
    error: undefined,
    setCard: jest.fn<string | undefined, [number]>(),
    unloadCard: jest.fn(),
    getImageUri: jest.fn(),
}
let source: Chat
let frames: FrameRequestCallback[]
let frameSpy: jest.SpyInstance

beforeEach(() => {
    useChatAccessState.setState({ leases: {} })
    jest.resetAllMocks()
    source = createSource()
    frames = []
    frameSpy = jest.spyOn(global, 'requestAnimationFrame').mockImplementation((callback) => {
        frames.push(callback)
        return frames.length
    })
    let nextFileId = 0
    jest.mocked(randomUUID).mockImplementation(() => `attachment-${++nextFileId}`)
    jest.mocked(FileOperations.copyFile).mockResolvedValue(true)
    jest.mocked(FileOperations.deleteFile).mockReturnValue(true)
    jest.mocked(FileOperations.fileInfo).mockReturnValue({ exists: true, size: 12 } as ReturnType<
        typeof FileOperations.fileInfo
    >)
    jest.mocked(mmkv.getBoolean).mockReturnValue(true)
    tokenizer.mockResolvedValue(7)
    jest.mocked(Tokenizer.getTokenizer).mockReturnValue(tokenizer)
    jest.mocked(db.query.chatCopy).mockReturnValue(source)
    jest.mocked(db.query.swipe).mockReturnValue(source.messages[0].swipes[1])
    jest.mocked(db.query.messageAttachments).mockReturnValue(source.messages[0].attachments)
    jest.mocked(db.query.chatAttachments).mockReturnValue(source.messages[0].attachments)
    jest.mocked(db.create.chat).mockReturnValue(99)
    jest.mocked(db.create.message).mockReturnValue(source.messages[0])
    userSelection.id = 2
    userSelection.setCard.mockReturnValue('User')
    jest.mocked(Characters.useUserStore.getState).mockReturnValue(userSelection)
    useChatState.getState().reset()
    jest.mocked(db.update.swipe).mockReturnValue(source.messages[0].swipes[1])
})

afterEach(() => frameSpy.mockRestore())

test('duplicating preserves variants and metadata without mutating the source, and copies attachments', async () => {
    const before = JSON.stringify(source)
    expect(await duplicateChat(source.id)).toBe(99)
    expect(db.query.chatCopy).toHaveBeenCalledWith(10, {})
    expect(FileOperations.copyFile).toHaveBeenCalledWith({
        from: '/original/image.png',
        to: '/attachments/attachment-1.png',
    })
    const input = jest.mocked(db.create.chat).mock.calls[0][0]
    expect(input).toMatchObject({ name: 'Original', character_id: 1, user_id: 2 })
    expect(input.messages![0].swipes.map((swipe) => swipe.active)).toEqual([false, true])
    expect(input.messages![0].attachments![0]).toMatchObject({
        uri: '/attachments/attachment-1.png',
        size: 12,
    })
    expect(input.messages![0].swipes[0]).not.toHaveProperty('id')
    expect(input.messages![0].attachments![0]).not.toHaveProperty('chat_entry_id')
    expect(JSON.stringify(source)).toBe(before)
})

test('forking passes the actual selected message ID to the copy query', async () => {
    await duplicateChat(10, { throughMessageId: 20 })
    expect(db.query.chatCopy).toHaveBeenCalledWith(10, { throughMessageId: 20 })
    jest.mocked(db.query.chatCopy).mockReturnValue(undefined)
    expect(await duplicateChat(10, { throughMessageId: 999 })).toBeUndefined()
    expect(db.create.chat).toHaveBeenCalledTimes(1)
})

test('copy failures clean up staged files and never touch source attachments', async () => {
    source.messages[0].attachments.push({
        ...source.messages[0].attachments[0],
        id: 41,
        uri: '/original/second.png',
    })
    jest.mocked(FileOperations.copyFile).mockResolvedValueOnce(true).mockResolvedValueOnce(false)
    await expect(duplicateChat(10)).rejects.toThrow('Failed to copy')
    expect(db.create.chat).not.toHaveBeenCalled()
    expect(FileOperations.deleteFile).toHaveBeenCalledWith('/attachments/attachment-1.png')
    expect(FileOperations.deleteFile).toHaveBeenCalledWith('/attachments/attachment-2.png')
    expect(FileOperations.deleteFile).not.toHaveBeenCalledWith('/original/image.png')
})

test('database insertion failures clean up successfully copied assets', async () => {
    jest.mocked(db.create.chat).mockImplementation(() => {
        throw new Error('insert failed')
    })
    await expect(duplicateChat(10)).rejects.toThrow('insert failed')
    expect(FileOperations.deleteFile).toHaveBeenCalledWith('/attachments/attachment-1.png')
    expect(FileOperations.deleteFile).not.toHaveBeenCalledWith('/original/image.png')
})

test('message insertion waits for attachment copies and saves the real file size', async () => {
    let finishCopy!: (success: boolean) => void
    jest.mocked(FileOperations.copyFile).mockReturnValueOnce(
        new Promise((resolve) => {
            finishCopy = resolve
        })
    )
    const pending = createMessage(10, {
        name: 'User',
        is_user: true,
        text: '{{char}}',
        attachmentUris: ['/camera/photo.png'],
    })
    expect(db.create.message).not.toHaveBeenCalled()
    finishCopy(true)
    await pending
    expect(db.create.message).toHaveBeenCalledWith(
        10,
        expect.objectContaining({
            swipes: [{ swipe: 'Selected elsewhere', active: true }],
            attachments: [
                expect.objectContaining({ uri: '/attachments/attachment-1.png', size: 12 }),
            ],
        })
    )
})

test('failed message writes clean up prepared files', async () => {
    jest.mocked(db.create.message).mockImplementation(() => {
        throw new Error('write failed')
    })
    await expect(
        createMessage(10, {
            name: 'User',
            is_user: true,
            text: '',
            attachmentUris: ['/camera/photo.png'],
        })
    ).rejects.toThrow('write failed')
    expect(FileOperations.deleteFile).toHaveBeenCalledWith('/attachments/attachment-1.png')
})

test('deletion commits before removing files and leaves files intact if the database fails', () => {
    jest.mocked(db.delete.chat).mockImplementationOnce(() => {
        throw new Error('delete failed')
    })
    expect(() => deleteChat(10)).toThrow('delete failed')
    expect(FileOperations.deleteFile).not.toHaveBeenCalled()
    useChatState.getState().setChat(10)
    deleteChat(10)
    expect(FileOperations.deleteFile).toHaveBeenCalledWith('/original/image.png')
    expect(useChatState.getState().id).toBeUndefined()
    expect(jest.mocked(db.delete.chat).mock.invocationCallOrder[1]).toBeLessThan(
        jest.mocked(FileOperations.deleteFile).mock.invocationCallOrder[0]
    )
})

test('message deletion also keeps files when its database delete fails', () => {
    jest.mocked(db.delete.message).mockImplementationOnce(() => {
        throw new Error('delete failed')
    })
    expect(() => deleteMessage(20)).toThrow('delete failed')
    expect(FileOperations.deleteFile).not.toHaveBeenCalled()
    deleteMessage(20)
    expect(FileOperations.deleteFile).toHaveBeenCalledWith('/original/image.png')
})

test('loading a missing chat preserves the current selection', async () => {
    useChatState.getState().setChat(42)
    expect(await loadChat(999)).toBe(false)
    expect(useChatState.getState().id).toBe(42)
    expect(Logger.errorToast).toHaveBeenCalled()
})

test('loading an empty chat clamps its scroll position to zero and can autoload its user', async () => {
    jest.mocked(db.query.chatMetadata).mockReturnValue({
        id: 10,
        character_id: 1,
        user_id: 3,
        scroll_offset: 500,
        messageCount: 0,
    })
    expect(await loadChat(10)).toBe(true)
    expect(userSelection.setCard).toHaveBeenCalledWith(3)
    expect(useChatState.getState().scrollData).toEqual({ cause: 'saveScroll', index: 0 })
    useChatState.getState().reset()
    expect(useChatState.getState().scrollData).toBeUndefined()
})

test('initial greetings use the target card name and leave temporal macros untouched', async () => {
    const card = {
        ...buildBlankCharacterCard('Character').data,
        id: 1,
        type: 'character',
        image_id: 1,
        avatar_crop: null,
        background_image: null,
        last_modified: 0,
        tags: [],
        links: [],
        first_mes: '{{char}} greets {user} {{time}}',
        alternate_greetings: [{ id: 3, character_id: 1, greeting: 'Another {{char}}' }],
    } as CharacterCard
    jest.mocked(Characters.db.query.card).mockResolvedValue(card)
    await createChat(1)
    expect(jest.mocked(db.create.chat).mock.calls[0][0].messages![0].swipes).toEqual([
        { swipe: 'Character greets User {{time}}', active: true },
        { swipe: 'Another Character', active: false },
    ])
})

test('import rebuilds ownership, drops external file references, and leaves its input intact', async () => {
    const imported = JSON.parse(JSON.stringify(source))
    const before = JSON.stringify(imported)
    await importChat(9, imported)
    const input = jest.mocked(db.create.chat).mock.calls[0][0]
    expect(input).toMatchObject({ character_id: 9, user_id: null, scroll_offset: 0 })
    expect(input.messages![0].attachments).toEqual([])
    expect(input.messages![0].swipes[1].active).toBe(true)
    expect(input).not.toHaveProperty('id')
    expect(JSON.stringify(imported)).toBe(before)
    await expect(importChat(9, {})).rejects.toThrow()
    expect(db.create.chat).toHaveBeenCalledTimes(1)
})

test('missing counts are calculated for the active swipe and existing counts are reused', async () => {
    const message = source.messages[0]
    expect(await countMessageTokens(message, tokenizer)).toBe(7)
    expect(tokenizer).toHaveBeenCalledWith('chosen', ['/original/image.png'])
    expect(db.update.swipe).toHaveBeenCalledWith(31, { token_length: 7 })
    message.swipes[1].token_length = 7
    const otherTokenizer = jest.fn(async () => 15)
    expect(await countMessageTokens(message, otherTokenizer)).toBe(7)
    expect(otherTokenizer).not.toHaveBeenCalled()
    tokenizer.mockResolvedValue(0)
    message.swipes[1].token_length = null
    expect(await countMessageTokens(message, tokenizer)).toBe(0)
})

test('saved counts and synthetic messages avoid tokenization and database writes', async () => {
    source.messages[0].swipes[1].token_length = 7
    expect(await countMessageTokens(source.messages[0], tokenizer)).toBe(7)
    expect(db.update.swipe).not.toHaveBeenCalled()
    expect(await countMessageTokens({ ...source.messages[0], id: -1 }, tokenizer)).toBe(0)
    expect(tokenizer).not.toHaveBeenCalled()
})

test('swipe edits include image token costs and use null for a failed token calculation', async () => {
    await updateSwipe(31, 'edited', { resetTimings: true, updateFinished: true })
    expect(tokenizer).toHaveBeenCalledWith('edited', ['/original/image.png'])
    expect(db.update.swipe).toHaveBeenCalledWith(
        31,
        expect.objectContaining({
            swipe: 'edited',
            token_length: 7,
            timings: null,
            gen_finished: expect.any(Date),
        })
    )
    tokenizer.mockRejectedValueOnce(new Error('tokenizer unavailable'))
    await updateSwipe(31, 'edited')
    expect(db.update.swipe).toHaveBeenLastCalledWith(
        31,
        expect.objectContaining({ token_length: null })
    )
})

test('export includes every variant so importing can preserve the selected swipe', async () => {
    expect(await exportChat(10)).toBe('Chatlogs--10.json')
    const [serialized] = jest.mocked(FileOperations.saveStringToDownload).mock.calls[0]
    const exported = JSON.parse(serialized)
    expect(exported.messages[0].swipes.map((swipe: { active: boolean }) => swipe.active)).toEqual([
        false,
        true,
    ])
    expect(exported.messages[0].swipes[1].swipe).toBe('chosen')
})

test('turn preparation cancels after attachment copying and cleans staged files without inserting messages', async () => {
    const controller = new AbortController()
    jest.mocked(FileOperations.copyFile).mockImplementationOnce(async () => {
        controller.abort()
        return true
    })
    await expect(
        createTurn(
            10,
            {
                text: 'hello',
                userName: 'User',
                characterName: 'Character',
                attachmentUris: ['/original/image.png'],
            },
            { signal: controller.signal, macros: { char: 'Character', user: 'User' } }
        )
    ).rejects.toThrow('cancelled')
    expect(db.create.turn).not.toHaveBeenCalled()
    expect(FileOperations.deleteFile).toHaveBeenCalledWith('/attachments/attachment-1.png')
})

test('turn transaction failure removes copied attachments', async () => {
    jest.mocked(db.create.turn).mockImplementationOnce(() => {
        throw new Error('rollback')
    })
    await expect(
        createTurn(
            10,
            {
                text: 'hello',
                userName: 'User',
                characterName: 'Character',
                attachmentUris: ['/original/image.png'],
            },
            { signal: new AbortController().signal, macros: { char: 'Character', user: 'User' } }
        )
    ).rejects.toThrow('rollback')
    expect(FileOperations.deleteFile).toHaveBeenCalledWith('/attachments/attachment-1.png')
})

test('fork/export source reasoning remains attached to copied swipe inputs', async () => {
    source.messages[0].swipes[1].reasoning = {
        swipe_id: source.messages[0].swipes[1].id,
        content: 'Saved reasoning',
        reset_length: 5,
    }
    await duplicateChat(source.id)
    expect(
        jest.mocked(db.create.chat).mock.calls[0][0].messages![0].swipes[1].reasoning
    ).toMatchObject({ content: 'Saved reasoning', reset_length: 5 })
})

test.each([
    { text: 'Edited answer', reasoning: 'Saved thought' },
    { text: 'Answer', reasoning: 'Edited thought' },
    { text: '', reasoning: 'Reasoning only' },
    { text: 'Answer', reasoning: '' },
])('manual editing establishes both continuation checkpoints: %j', async (input) => {
    await editSwipe(31, input)
    expect(db.update.swipe).toHaveBeenCalledWith(
        31,
        expect.objectContaining({
            swipe: input.text,
            reasoning: input.reasoning,
            reset_length: input.text.length,
            resetReasoningLength: input.reasoning.length,
        })
    )
})

describe('attachment edits', () => {
    const edit = {
        swipeId: 31,
        text: 'edited',
        reasoning: '',
        retainedAttachmentIds: [],
        attachmentUris: ['/picked/new.png'],
    }
    test('copies new files before committing, then removes only the files returned by the commit', async () => {
        jest.mocked(db.query.swipeContext).mockReturnValue({ chat_id: 10 } as ReturnType<
            typeof db.query.swipeContext
        >)
        jest.mocked(db.update.message).mockImplementation(() => {
            expect(FileOperations.copyFile).toHaveBeenCalled()
            expect(FileOperations.deleteFile).not.toHaveBeenCalled()
            return [{ uri: '/attachments/old.png' }] as ReturnType<typeof db.update.message>
        })
        await editMessage(20, edit)
        expect(FileOperations.deleteFile).toHaveBeenCalledWith('/attachments/old.png')
        expect(FileOperations.deleteFile).not.toHaveBeenCalledWith('/attachments/attachment-1.png')
    })
    test('failed commits remove new copies and preserve old attachment files', async () => {
        jest.mocked(db.query.swipeContext).mockReturnValue({ chat_id: 10 } as ReturnType<
            typeof db.query.swipeContext
        >)
        jest.mocked(db.update.message).mockImplementation(() => {
            throw new Error('write failed')
        })
        await expect(editMessage(20, edit)).rejects.toThrow('write failed')
        expect(FileOperations.deleteFile).toHaveBeenCalledWith('/attachments/attachment-1.png')
        expect(FileOperations.deleteFile).not.toHaveBeenCalledWith('/attachments/old.png')
    })
    test('an incomplete copy does not commit or delete existing files', async () => {
        jest.mocked(db.query.swipeContext).mockReturnValue({ chat_id: 10 } as ReturnType<
            typeof db.query.swipeContext
        >)
        jest.mocked(FileOperations.copyFile).mockResolvedValueOnce(false)
        await expect(editMessage(20, edit)).rejects.toThrow('Failed to copy')
        expect(db.update.message).not.toHaveBeenCalled()
        expect(FileOperations.deleteFile).not.toHaveBeenCalledWith('/attachments/old.png')
    })
})
