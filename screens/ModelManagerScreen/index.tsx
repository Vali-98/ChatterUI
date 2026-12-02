import { useRouter } from 'expo-router'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Pressable, SectionList, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

import IconButton from '@components/buttons/IconButton'
import DownloadList from '@components/downloads/DownloadList'
import ThemedIcon from '@components/icons/ThemedIcon'
import TText from '@components/text/TText'
import ContextMenu from '@components/views/ContextMenu'
import HeaderButton from '@components/views/HeaderButton'
import HeaderTitle from '@components/views/HeaderTitle'
import { useLocalModelResourceState } from '@lib/engine/generation/localResource'
import { Model } from '@lib/engine/Local/Model'
import { useLiveQueryAsync } from '@lib/hooks/liveQuery'
import { useModelSortStore } from '@lib/state/modelSortStore'
import { Theme } from '@lib/theme/ThemeManager'

import CurrentModelCard from './CurrentModelCard'
import ModelEmpty from './ModelEmpty'
import ModelItem from './ModelItem'
import ModelNewMenu from './ModelNewMenu'

// Set false after checking the sort controls with a single installed model.
const DEBUG_SHOW_MODEL_SORT = __DEV__

const ModelManagerScreen = () => {
    const { t } = useTranslation()
    const router = useRouter()
    const { spacing, color } = Theme.useTheme()
    const { data: modelList } = useLiveQueryAsync(Model.getModelListQuery(), {
        key: ['model-list'],
        watch: [{ table: 'model_data' }, { table: 'model_mmproj_links' }],
    })
    const { data: mmprojList } = useLiveQueryAsync(Model.getMMPROJListQuery(), {
        key: ['mmproj-list'],
        watch: [{ table: 'model_data' }, { table: 'model_mmproj_links' }],
    })
    const modelLoading = useLocalModelResourceState((state) => state.operations > 0)
    const [modelImporting, setModelImporting] = useState(false)
    const [showProjectors, setShowProjectors] = useState(false)
    const sortBy = useModelSortStore((state) => state.sortBy)
    const ascending = useModelSortStore((state) => state.ascending)
    const setSortBy = useModelSortStore((state) => state.setSortBy)
    const toggleDirection = useModelSortStore((state) => state.toggleDirection)
    const sortOptions: { value: 'created' | 'recent' | 'name'; label: string }[] = [
        { value: 'created', label: t('model.sort.created') },
        { value: 'recent', label: t('model.sort.recent') },
        { value: 'name', label: t('common.labels.name') },
    ]
    const sortedModels = useMemo(
        () =>
            [...modelList].sort((a, b) => {
                const result =
                    sortBy === 'name'
                        ? a.name.localeCompare(b.name, undefined, {
                              numeric: true,
                              sensitivity: 'base',
                          })
                        : sortBy === 'recent'
                          ? (a.last_loaded_at ?? 0) - (b.last_loaded_at ?? 0)
                          : a.create_date - b.create_date
                return ascending ? result : -result
            }),
        [modelList, sortBy, ascending]
    )
    const sections = [
        { key: 'models', title: t('model.title'), data: sortedModels, count: modelList.length },
        {
            key: 'projectors',
            title: t('model.mtmd'),
            data: showProjectors ? mmprojList : [],
            count: mmprojList.length,
        },
    ].filter((section) => section.count > 0)

    return (
        <SafeAreaView
            edges={['bottom']}
            style={{
                paddingTop: spacing.xl,
                rowGap: 12,
                paddingHorizontal: spacing.xl,
                paddingBottom: spacing.xl2,
                flex: 1,
            }}>
            <HeaderTitle title={t('model.title')} />
            <HeaderButton
                headerRight={() => (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
                        <ModelNewMenu
                            modelImporting={modelImporting}
                            setModelImporting={setModelImporting}
                        />
                        <IconButton
                            iconName="setting"
                            accessibilityLabel={t('model.settings.title')}
                            disabled={modelImporting}
                            onPress={() => router.push('/modelSettings')}
                        />
                    </View>
                )}
            />
            <CurrentModelCard importing={modelImporting} />
            <SectionList
                style={{ flex: 1 }}
                contentContainerStyle={{ flexGrow: 1, rowGap: 8 }}
                sections={sections}
                renderItem={({ item }) => (
                    <ModelItem
                        item={item}
                        mmprojList={mmprojList}
                        modelLoading={modelLoading}
                        modelImporting={modelImporting}
                    />
                )}
                stickySectionHeadersEnabled={false}
                renderSectionHeader={({ section }) => {
                    if (section.key === 'projectors')
                        return (
                            <Pressable
                                accessibilityRole="button"
                                accessibilityState={{ expanded: showProjectors }}
                                onPress={() => setShowProjectors((previous) => !previous)}
                                style={{
                                    flexDirection: 'row',
                                    alignItems: 'center',
                                    gap: 8,
                                    paddingTop: modelList.length > 0 ? 32 : 16,
                                    paddingBottom: 16,
                                }}>
                                <TText size={18} style={{ flex: 1, fontWeight: '500' }}>
                                    {section.title} ({section.count})
                                </TText>
                                <ThemedIcon iconName={showProjectors ? 'up' : 'down'} size={16} />
                            </Pressable>
                        )
                    return (
                        <View
                            style={{
                                flexDirection: 'row',
                                alignItems: 'center',
                                gap: 8,
                                paddingVertical: 12,
                            }}>
                            <TText size={20} style={{ flex: 1, fontWeight: '500' }}>
                                {section.title}
                            </TText>
                            {(modelList.length > 1 || DEBUG_SHOW_MODEL_SORT) && (
                                <>
                                    <ContextMenu placement="bottom">
                                        <ContextMenu.Trigger
                                            style={{
                                                flexDirection: 'row',
                                                alignItems: 'center',
                                                gap: 8,
                                                paddingHorizontal: 8,
                                                paddingVertical: 4,
                                                borderWidth: 1,
                                                borderColor: color.neutral._400,
                                                borderRadius: 12,
                                            }}>
                                            <TText color="400">
                                                {
                                                    sortOptions.find(
                                                        (option) => option.value === sortBy
                                                    )?.label
                                                }
                                            </TText>
                                        </ContextMenu.Trigger>
                                        <ContextMenu.Body>
                                            {sortOptions.map((option) => (
                                                <ContextMenu.Button
                                                    key={option.value}
                                                    label={option.label}
                                                    style={
                                                        option.value === sortBy
                                                            ? {
                                                                  backgroundColor:
                                                                      color.neutral._300,
                                                              }
                                                            : {}
                                                    }
                                                    onPress={() => {
                                                        setSortBy(option.value)
                                                    }}
                                                />
                                            ))}
                                        </ContextMenu.Body>
                                    </ContextMenu>
                                    <IconButton
                                        level="muted"
                                        iconName={{
                                            family: 'octicons',
                                            name: ascending ? 'sort-asc' : 'sort-desc',
                                        }}
                                        accessibilityLabel={t(
                                            ascending
                                                ? 'model.sort.ascending'
                                                : 'model.sort.descending'
                                        )}
                                        onPress={toggleDirection}
                                    />
                                </>
                            )}
                        </View>
                    )
                }}
                keyExtractor={(item) => item.id.toString()}
                removeClippedSubviews={false}
                showsVerticalScrollIndicator={false}
                ListHeaderComponent={
                    <View style={{ gap: 12 }}>
                        {modelImporting && (
                            <TText color="400">{t('common.messages.importingFile')}</TText>
                        )}
                        <DownloadList />
                    </View>
                }
                ListEmptyComponent={ModelEmpty}
            />
        </SafeAreaView>
    )
}

export default ModelManagerScreen
