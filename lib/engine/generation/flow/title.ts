import { Chats } from '@lib/state/chat'
import { loadMessageMetadata, loadMessages } from '@lib/state/chat/db'
import { useSummarySettingsStore } from '@lib/summaries/settingsStore'

import { getDataSources } from '../../DataSources'
import { createRequestSource } from '../../DataSources/requestSource'
import { createSummaryDataSource } from '../../DataSources/summarySource'
import { buildContext } from '../contextBuilder'
import type { GenerationFields } from '../fields'
import { executeGeneration } from '../request'
import { useGenerationQueue, type Generation } from '../store'

export async function generateTitle(operation: Generation, common: GenerationFields) {
    operation.controller.signal.throwIfAborted()
    if (Chats.db.query.chatName(operation.chatId) !== 'New Chat') return
    const fields: GenerationFields = {
        ...common,
        ...(common.mode === 'local' ? { local: { ...common.local, saveKV: false } } : {}),
        overrides: [],
        messages: undefined,
        dataSources: await getDataSources(operation.chatId, {
            macros: common.macros!,
            tokenizer: common.tokenizer,
        }),
        loadMetadata: async (beforeId, ranges) =>
            loadMessageMetadata(operation.chatId, {
                beforeId: Number.isFinite(beforeId) ? beforeId : undefined,
                throughId: common.throughId,
                limit: 128,
                excludeRanges: ranges.map(({ startEntryId, endEntryId }) => ({
                    start_entry_id: startEntryId,
                    end_entry_id: endEntryId,
                })),
            }),
        loadMessages: async (ids) => loadMessages(operation.chatId, ids),
    }
    if (useSummarySettingsStore.getState().enabled)
        fields.dataSources.push(createSummaryDataSource(operation.chatId, common.summaryCutoff))
    fields.dataSources.push(
        await createRequestSource(
            fields,
            'title',
            'Generate a short 2-4 word title for this chat. Only respond with the title and nothing else.',
            'afterLast'
        )
    )
    useGenerationQueue.getState().update(operation, { stage: 'title' })
    const context = await buildContext(fields)
    let title = ''
    await executeGeneration(fields, {
        prompt: context.prompt,
        signal: operation.controller.signal,
        onData: (output) => {
            if (output.type === 'text') title += output.content
        },
        onComplete: () => {
            title = title
                .trim()
                .replace(/["'.*]/g, '')
                .replace(/\b\w/g, (char) => char.toUpperCase())
                .trim()
            if (!title) throw new Error('Generated title was blank')
            if (Chats.db.query.chatName(operation.chatId) === 'New Chat')
                Chats.db.update.chat(
                    operation.chatId,
                    { name: title },
                    { mutationToken: operation.mutationToken }
                )
        },
    })
}
