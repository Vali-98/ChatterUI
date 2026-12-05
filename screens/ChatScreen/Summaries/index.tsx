import { useFocusEffect, useRouter } from 'expo-router'
import { type ComponentProps, useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ScrollView, View } from 'react-native'

import IconButton from '@components/buttons/IconButton'
import ListButton from '@components/buttons/ListButton'
import ThemedButton from '@components/buttons/ThemedButton'
import ThemedTextInput from '@components/input/ThemedTextInput'
import TText from '@components/text/TText'
import Alert from '@components/views/Alert'
import BottomSheet, { useBottomSheetRef } from '@components/views/BottomSheet'
import BottomSheetControls, { BottomSheetButton } from '@components/views/BottomSheetControls'
import ListCard, { ListCardSection } from '@components/views/ListCard'
import ThemedSpinner from '@components/views/ThemedSpinner'
import type { ChatSummary } from '@db/schema'
import {
    generateChatSummary,
    continueChatSummary,
    regenerateChatSummary,
    regenerateChatSummaryWithLatestHistory,
} from '@lib/engine/generation/action'
import {
    useChatGeneration,
    useCanStartGeneration,
    type GenerationStatus,
} from '@lib/engine/generation/hooks'
import { useGenerationQueue } from '@lib/engine/generation/store'
import { useLiveQuerySync } from '@lib/hooks/liveQuery'
import { contextHistory } from '@lib/queries/contextAllocation'
import { useChatEditable } from '@lib/state/chat/access'
import { Logger } from '@lib/state/Logger'
import { deleteSummary, saveSummary } from '@lib/summaries/actions'
import { summaryManagerList, summaryInputList } from '@lib/summaries/db'
import { useSummaryPanelState } from '@lib/summaries/panelState'
import { useSummarySettingsStore } from '@lib/summaries/settingsStore'
import { Theme } from '@lib/theme/ThemeManager'

const SummaryEditor = ({
    summary,
    operation,
    enabled,
    editable,
    select,
}: {
    summary: ChatSummary & { sourceCount: number; inputCount?: number }
    operation?: GenerationStatus
    enabled: boolean
    editable: boolean
    select: (id?: number) => void
}) => {
    const { t } = useTranslation()
    const [showSources, setShowSources] = useState(false)
    const archived = summary.status !== 'draft' && summary.status !== 'accepted'
    const { data: inputs } = useLiveQuerySync(summaryInputList(summary.id), {
        key: ['summary-inputs', summary.id],
        watch: [{ table: 'summary_inputs' }, { table: 'chat_summaries' }],
    })
    const [content, setContent] = useState(summary.content)
    const [contentHeight, setContentHeight] = useState<number>()
    const { data: history } = useLiveQuerySync(contextHistory(summary.chat_id), {
        key: ['summary-eligible-history', summary.chat_id],
        watch: [{ table: 'chat_entries' }, { table: 'chat_swipes' }],
    })
    const eligibleEnd = history
        .filter((message) => !message.is_user && message.has_content)
        .at(-2)?.id
    const canReplace =
        summary.status === 'draft' &&
        summary.kind !== 'consolidation' &&
        eligibleEnd !== undefined &&
        eligibleEnd > summary.end_entry_id
    const { color } = Theme.useTheme()
    const run = (action: () => unknown) => {
        try {
            action()
        } catch (error) {
            Logger.errorToast(t('summary.actionFailed'), error)
        }
    }
    const handleDelete = () =>
        Alert.alert({
            title: t('summary.deleteTitle'),
            description: t('summary.deleteConfirm'),
            buttons: [
                { label: t('common.actions.cancel') },
                {
                    label: t('common.actions.delete'),
                    type: 'warning',
                    onPress: () =>
                        run(() => {
                            deleteSummary(summary.id)
                            select()
                        }),
                },
            ],
        })
    return (
        <View style={{ flexShrink: 1, rowGap: 12 }}>
            <ScrollView
                keyboardShouldPersistTaps="handled"
                style={{ flexGrow: 0, flexShrink: 1 }}
                contentContainerStyle={{ rowGap: 12 }}>
                {(summary.status !== 'accepted' || summary.kind === 'consolidation') && (
                    <TText color="400">
                        {summary.status !== 'accepted' &&
                            t(
                                summary.status === 'replaced'
                                    ? 'summary.previous'
                                    : `summary.status.${summary.status}`
                            )}
                        {summary.kind === 'consolidation' && (
                            <>
                                {summary.status !== 'accepted' ? ' · ' : ''}
                                {t('summary.inputCoverage', { count: summary.inputCount })}
                            </>
                        )}
                    </TText>
                )}
                {!!summary.error && (
                    <TText style={{ color: color.error._400 }}>{summary.error.message}</TText>
                )}
                {summary.source_changed && (
                    <TText style={{ color: color.warning._700 }}>
                        {t('summary.sourceChanged')}
                    </TText>
                )}
                {operation ? (
                    <ListCard
                        active={false}
                        style={{
                            paddingHorizontal: 16,
                            paddingVertical: 12,
                            alignItems: 'center',
                            columnGap: 16,
                        }}>
                        <View
                            style={{
                                flex: 1,
                                flexDirection: 'row',
                                alignItems: 'center',
                                columnGap: 12,
                            }}>
                            <ThemedSpinner />
                            <TText color="400">
                                {t(
                                    `summary.tasks.running.${summary.kind === 'consolidation' ? 'consolidation' : 'summary'}`
                                )}
                            </TText>
                        </View>
                        <ThemedButton
                            label={t('common.actions.cancel')}
                            variant="secondary"
                            viewStyle={{ paddingHorizontal: 12 }}
                            disabled={operation.summaryController?.signal.aborted}
                            onPress={() =>
                                useGenerationQueue.getState().cancelSummary(operation.chatId)
                            }
                        />
                    </ListCard>
                ) : (
                    <ThemedTextInput
                        multiline
                        value={content}
                        onChangeText={setContent}
                        onContentSizeChange={(event) =>
                            setContentHeight(Math.ceil(event.nativeEvent.contentSize.height))
                        }
                        scrollEnabled={false}
                        editable={!archived && editable}
                        fieldStyle={{
                            borderColor: summary.source_changed
                                ? color.warning._500
                                : color.neutral._400,
                        }}
                        style={{ height: contentHeight, textAlignVertical: 'top' }}
                        toolbar={
                            !archived ? (
                                <>
                                    <ThemedTextInput.Action
                                        iconName="reload"
                                        label={t('summary.regenerate')}
                                        disabled={!!operation || !enabled}
                                        onPress={() =>
                                            run(() => {
                                                regenerateChatSummary(summary.chat_id, summary.id)
                                            })
                                        }
                                    />
                                    {canReplace && (
                                        <ThemedTextInput.Action
                                            iconName="double-right"
                                            label={t('summary.replaceWithNewer')}
                                            disabled={!!operation || !enabled}
                                            onPress={() =>
                                                run(() =>
                                                    regenerateChatSummaryWithLatestHistory(
                                                        summary.chat_id,
                                                        summary.id
                                                    )
                                                )
                                            }
                                        />
                                    )}
                                    {summary.status === 'draft' && (
                                        <ThemedTextInput.Action
                                            iconName="forward"
                                            label={t('summary.continue')}
                                            disabled={
                                                !!operation || !enabled || summary.source_changed
                                            }
                                            onPress={() =>
                                                run(() =>
                                                    continueChatSummary(
                                                        summary.chat_id,
                                                        summary.id,
                                                        content
                                                    )
                                                )
                                            }
                                        />
                                    )}
                                </>
                            ) : undefined
                        }
                    />
                )}
                {summary.kind === 'consolidation' && (
                    <>
                        <ThemedButton
                            variant="tertiary"
                            label={t('summary.viewSources', { count: inputs.length })}
                            onPress={() => setShowSources(!showSources)}
                        />
                        {showSources &&
                            inputs.map((input) => (
                                <ListButton
                                    key={input.id}
                                    active={false}
                                    onPress={() => select(input.id)}
                                    style={{ padding: 12 }}>
                                    <TText numberOfLines={3}>{input.content}</TText>
                                </ListButton>
                            ))}
                    </>
                )}
            </ScrollView>
            {!!summary.error && (
                <TText color="400" size={12}>
                    {t('summary.compressionFallback')}
                </TText>
            )}
            {!archived && (
                <BottomSheetControls>
                    <BottomSheetButton
                        label={t('common.actions.delete')}
                        variant="secondary"
                        disabled={!editable}
                        onPress={handleDelete}
                        level="error"
                    />
                    <BottomSheetButton
                        label={t('common.actions.save')}
                        disabled={!editable || !content.trim()}
                        onPress={() =>
                            run(() => {
                                saveSummary(summary.id, content)
                                select()
                            })
                        }
                    />
                </BottomSheetControls>
            )}
        </View>
    )
}

const SummaryEditorSheet = ({
    summary,
    operation,
    enabled,
    editable,
    select,
    onSettings,
}: Omit<ComponentProps<typeof SummaryEditor>, 'summary'> & {
    summary?: ComponentProps<typeof SummaryEditor>['summary']
    onSettings: () => void
}) => {
    const { t } = useTranslation()
    const ref = useBottomSheetRef()
    const summaryId = summary?.id
    useEffect(() => {
        if (summaryId !== undefined) ref.current?.open()
        else ref.current?.close()
    }, [summaryId, ref])
    const selectSummary = (id?: number) => {
        if (id === undefined) ref.current?.close()
        else select(id)
    }
    return (
        <BottomSheet
            ref={ref}
            onClose={() => select()}
            bodyContainerStyle={{ paddingHorizontal: 16, paddingVertical: 16, rowGap: 12 }}>
            {summary && (
                <>
                    <View style={{ flexDirection: 'row', alignItems: 'center', columnGap: 12 }}>
                        <TText size={18} numberOfLines={1} style={{ flex: 1 }}>
                            {`${t('summary.status.accepted')} · ${t('summary.coverage', { count: summary.sourceCount })}`}
                        </TText>
                        <IconButton
                            iconName="setting"
                            variant="tertiary"
                            accessibilityLabel={t('summary.settings')}
                            onPress={onSettings}
                        />
                    </View>
                    <SummaryEditor
                        key={`${summary.id}:${summary.content}`}
                        summary={summary}
                        operation={operation}
                        enabled={enabled}
                        editable={editable}
                        select={selectSummary}
                    />
                </>
            )}
        </BottomSheet>
    )
}

const SummarySheet = () => {
    const { t } = useTranslation()
    const { color } = Theme.useTheme()
    const [showPrevious, setShowPrevious] = useState(false)
    const router = useRouter()
    const ref = useBottomSheetRef()
    const { chatId, summaryId, select, close } = useSummaryPanelState()
    useFocusEffect(useCallback(() => () => close(), [close]))
    const enabled = useSummarySettingsStore((state) => state.enabled)
    const canGenerate = useCanStartGeneration(chatId)
    const currentOperation = useChatGeneration(chatId)
    const editable = useChatEditable(chatId ?? -1)
    const { data: summaries } = useLiveQuerySync(summaryManagerList(chatId ?? -1), {
        key: ['summary-manager', chatId],
        watch: [
            { table: 'chat_summaries' },
            { table: 'summary_sources' },
            { table: 'summary_inputs' },
        ],
        enabled: chatId !== undefined,
    })
    const operationFor = (id?: number) =>
        currentOperation?.summaryId !== undefined &&
        (currentOperation.summaryId === id ||
            summaries
                .find((summary) => summary.id === id)
                ?.dependentIds.includes(currentOperation.summaryId) ||
            summaries.some(
                (draft) => draft.id === currentOperation.summaryId && draft.replaces_id === id
            ))
            ? currentOperation
            : undefined
    const operation = operationFor(summaryId)
    const activeSummaryId = currentOperation?.summaryId
    useEffect(() => {
        if (activeSummaryId !== undefined) select(activeSummaryId)
    }, [activeSummaryId, select])
    const visible = summaries.filter((item) =>
        showPrevious
            ? item.status === 'replaced'
            : item.status === 'draft' || item.status === 'accepted'
    )
    useEffect(() => {
        if (chatId !== undefined) ref.current?.open()
        else ref.current?.close()
    }, [chatId, ref])
    const openSettings = () => {
        close()
        router.push('/summarySettings')
    }
    const run = (action: () => unknown) => {
        try {
            action()
        } catch (error) {
            Logger.errorToast(t('summary.actionFailed'), error)
        }
    }
    return (
        <BottomSheet
            ref={ref}
            onClose={close}
            sheetStyle={{ flex: 1 }}
            bodyContainerStyle={{
                paddingHorizontal: 16,
                paddingVertical: 16,
                flex: 1,
                rowGap: 12,
            }}>
            <View
                style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                }}>
                <TText size={18} numberOfLines={1} style={{ flex: 1 }}>
                    {t('summary.title')}
                </TText>
                <IconButton
                    iconName="setting"
                    variant="tertiary"
                    accessibilityLabel={t('summary.settings')}
                    onPress={openSettings}
                />
            </View>
            {!enabled && <TText>{t('summary.disabled')}</TText>}
            {summaries.some((item) => item.status === 'draft' && !operationFor(item.id)) && (
                <TText style={{ color: color.warning._700 }}>{t('summary.paused')}</TText>
            )}
            {summaries.some((item) => item.status === 'replaced') && (
                <ThemedButton
                    variant="tertiary"
                    label={t(showPrevious ? 'summary.current' : 'summary.previous')}
                    onPress={() => setShowPrevious(!showPrevious)}
                />
            )}
            {visible.length ? (
                <ScrollView style={{ flex: 1 }} contentContainerStyle={{ rowGap: 8 }}>
                    {visible.map((item) => {
                        const busy = !!operationFor(item.id)
                        const active = item.status === 'accepted'
                        const needsReview =
                            !busy && (item.source_changed || item.status === 'draft')
                        return (
                            <ListButton
                                key={item.id}
                                active={active}
                                warning={needsReview}
                                style={{ paddingHorizontal: 12, columnGap: 20 }}
                                onPress={() => select(item.id)}>
                                <ListCardSection style={{ flex: 1, paddingVertical: 12 }}>
                                    <View style={{ flex: 1, rowGap: 4 }}>
                                        <TText color={active ? '100' : '400'}>
                                            {t(`summary.kind.${item.kind}`)} ·{' '}
                                            {t(`summary.status.${item.status}`)}
                                            {item.source_changed
                                                ? ` · ${t('summary.changed')}`
                                                : ''}
                                        </TText>
                                        <TText numberOfLines={3} color="400">
                                            {item.content || t('summary.unfinished')}
                                        </TText>
                                    </View>
                                </ListCardSection>
                                {busy && (
                                    <ListCardSection>
                                        <ThemedSpinner />
                                    </ListCardSection>
                                )}
                            </ListButton>
                        )
                    })}
                </ScrollView>
            ) : (
                <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
                    <TText color="400" style={{ textAlign: 'center' }}>
                        {t('summary.empty')}
                    </TText>
                </View>
            )}
            <ThemedButton
                label={t('summary.generate')}
                iconName="plus"
                variant="primary"
                level="primary"
                disabled={
                    !enabled ||
                    !canGenerate ||
                    summaries.some((item) => item.status === 'draft') ||
                    !!currentOperation
                }
                onPress={() => {
                    if (chatId !== undefined)
                        run(() => {
                            generateChatSummary(chatId)
                        })
                }}
            />
            <SummaryEditorSheet
                summary={summaries.find((item) => item.id === summaryId)}
                operation={operation}
                enabled={enabled && canGenerate}
                editable={editable}
                select={select}
                onSettings={openSettings}
            />
        </BottomSheet>
    )
}
export default SummarySheet
