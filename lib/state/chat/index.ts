import * as chatActions from './actions'
import { db } from './db'
import { useChatState } from './state'

export const Chats = {
    db: db,
    actions: chatActions,
    useChatState: useChatState,
}

export type { Chat, ChatMessage, ScrollData } from './types'
