import { extractPngTextChunk } from '@vali98/react-native-png-utils'
import { and, asc, between, eq, like } from 'drizzle-orm'
import { Asset } from 'expo-asset'

import { db, sqliteDB } from '@db/db'
import { characters, chatEntries, chats, chatSwipes } from '@db/schema'
import { copyImageFile, deleteImageFile, getCardImageUri } from '@lib/state/characters/images'
import { characterCardV2Schema } from '@lib/state/characters/schema'
import { FileOperations } from '@lib/utils/file'

export const TEST_COUNT = 10_000
const FIRST_ID = 90_000_001
const LAST_ID = FIRST_ID + TEST_COUNT - 1
const CHAT_NAME = '[DEV] 10,000 test messages'
const testCharacters = and(
    between(characters.id, FIRST_ID, LAST_ID),
    like(characters.name, '[DEV] AI Bot %')
)

// Yield between batches so the screen can show progress during fixture creation.
const nextBatch = () => new Promise<void>((resolve) => setTimeout(resolve, 0))
type Progress = (completed: number, total: number) => void

export const addTestCharacters = async (onProgress: Progress) => {
    if (
        db
            .select()
            .from(characters)
            .where(between(characters.id, FIRST_ID, LAST_ID))
            .get()
    )
        throw new Error('The test character ID range is occupied. Remove test characters first.')

    const [asset] = await Asset.loadAsync(require('../../../assets/models/aibot.raw'))
    if (!asset.localUri) throw new Error('AI Bot image is unavailable')
    const file = await FileOperations.readBase64Async(asset.localUri)
    if (!file) throw new Error('Could not read AI Bot')
    const [chunk] = extractPngTextChunk(file, { keywords: ['Description'] })
    if (!chunk) throw new Error('AI Bot character data is missing')
    const { data } = characterCardV2Schema.parse(JSON.parse(chunk.data))

    for (let offset = 0; offset < TEST_COUNT; offset += 100) {
        const copied: number[] = []
        try {
            for (let i = 0; i < 100; i++) {
                const id = FIRST_ID + offset + i
                if (FileOperations.fileExists(getCardImageUri(id)))
                    throw new Error(`Image ${id} already exists`)
                copied.push(id)
                await copyImageFile(id, asset.localUri)
            }
            sqliteDB.withTransactionSync(() => {
                for (const id of copied)
                    db.insert(characters)
                        .values({
                            ...data,
                            id,
                            type: 'character',
                            name: `[DEV] AI Bot ${id}`,
                            image_id: id,
                        })
                        .run()
            })
        } catch (error) {
            for (const id of copied) await deleteImageFile(id)
            throw error
        }
        onProgress(offset + 100, TEST_COUNT)
        await nextBatch()
    }
}

export const removeTestCharacters = async (onProgress: Progress) => {
    const rows = db.select().from(characters).where(testCharacters).all()
    for (let offset = 0; offset < rows.length; offset += 100) {
        const batch = rows.slice(offset, offset + 100)
        for (const row of batch) await deleteImageFile(row.image_id)
        sqliteDB.withTransactionSync(() => {
            for (const row of batch) db.delete(characters).where(eq(characters.id, row.id)).run()
        })
        onProgress(Math.min(offset + 100, rows.length), rows.length)
        await nextBatch()
    }
}

export const addTestMessages = async (onProgress: Progress) => {
    const character = db
        .select()
        .from(characters)
        .where(eq(characters.type, 'character'))
        .orderBy(asc(characters.id))
        .get()
    if (!character) throw new Error('Create a character first')
    if (db.select().from(chats).where(eq(chats.id, FIRST_ID)).get())
        throw new Error('The test chat ID is occupied. Remove test messages first.')

    db.insert(chats).values({ id: FIRST_ID, character_id: character.id, name: CHAT_NAME }).run()
    const text = 'a'.repeat(1000)
    for (let offset = 0; offset < TEST_COUNT; offset += 100) {
        sqliteDB.withTransactionSync(() => {
            for (let i = offset; i < offset + 100; i++) {
                const isUser = i % 2 === 0
                const { id } = db
                    .insert(chatEntries)
                    .values({
                        chat_id: FIRST_ID,
                        is_user: isUser,
                        name: isUser ? 'User' : character.name,
                        order: i,
                    })
                    .returning({ id: chatEntries.id })
                    .get()
                db.insert(chatSwipes).values({ entry_id: id, swipe: text, active: true }).run()
            }
        })
        onProgress(offset + 100, TEST_COUNT)
        await nextBatch()
    }
    return character.name
}

export const removeTestMessages = () => {
    // Foreign-key cascades remove this chat's entries and swipes.
    db.delete(chats)
        .where(and(eq(chats.id, FIRST_ID), eq(chats.name, CHAT_NAME)))
        .run()
}
