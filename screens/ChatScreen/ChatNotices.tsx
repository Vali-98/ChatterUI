import { useTranslation } from 'react-i18next'

import Notice, { NoticeAction } from '@components/views/Notice'
import NoticeProgress from '@components/views/NoticeProgress'
import { useChatGeneration } from '@lib/engine/generation/hooks'
import { useGenerationQueue } from '@lib/engine/generation/store'
import { useLiveQuerySync } from '@lib/hooks/liveQuery'
import { summaryList } from '@lib/summaries/db'
import { useSummaryPanelState } from '@lib/summaries/panelState'
import { useSummarySettingsStore } from '@lib/summaries/settingsStore'

const ChatNotices = ({ chatId }: { chatId: number }) => {
    const { t } = useTranslation()
    const open = useSummaryPanelState((state) => state.open)
    const warn = useSummarySettingsStore((state) => state.warnOnSourceChanges)
    const { data: summaries } = useLiveQuerySync(summaryList(chatId), {
        key: ['summary-notices', chatId],
        watch: [{ table: 'chat_summaries' }],
    })
    const operation = useChatGeneration(chatId)
    const summarizing = operation?.stage === 'summarizing' || operation?.summaryId !== undefined
    const activeSummary = summaries.find((summary) => summary.id === operation?.summaryId)
    const progressLabel = summarizing
        ? activeSummary?.kind === 'consolidation'
            ? t('summary.tasks.running.consolidation')
            : t('summary.tasks.running.summary')
        : t('summary.tasks.running.title')
    const unresolved = summaries.filter(
        (summary) =>
            (summary.status === 'draft' ||
                (warn && summary.status === 'accepted' && summary.source_changed)) &&
            summary.id !== operation?.summaryId &&
            summary.id !== activeSummary?.replaces_id
    )
    return (
        <>
            {operation && (summarizing || operation.stage === 'title') && (
                <NoticeProgress
                    scope="chat"
                    key={summarizing ? 'summary' : 'title'}
                    variant="neutral"
                    label={progressLabel}
                    actions={
                        <NoticeAction
                            label={t('common.actions.cancel')}
                            disabled={
                                operation.controller.signal.aborted ||
                                (summarizing && operation.summaryController?.signal.aborted)
                            }
                            accessibilityLabel={t('common.actions.cancel')}
                            onPress={() => {
                                if (summarizing) useGenerationQueue.getState().cancelSummary(chatId)
                                else useGenerationQueue.getState().cancel(chatId)
                            }}
                        />
                    }
                />
            )}
            {unresolved.map((summary) => (
                <Notice
                    scope="chat"
                    key={summary.id}
                    label={t(summary.status === 'draft' ? 'summary.unfinished' : 'summary.changed')}
                    onPress={() => open(chatId, summary.id)}
                    variant={summary.error?.reason === 'failed' ? 'error' : 'warning'}
                />
            ))}
        </>
    )
}
export default ChatNotices
