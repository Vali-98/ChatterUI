import { count, eq, notInArray } from 'drizzle-orm'
import { useFocusEffect } from 'expo-router'
import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { BackHandler, Text, View } from 'react-native'
import { useMMKVBoolean } from 'react-native-mmkv'
import Animated, { FadeIn, FadeOut, LinearTransition } from 'react-native-reanimated'
import { useShallow } from 'zustand/react/shallow'

import IconButton from '@components/buttons/IconButton'
import ListEditorSheet from '@components/input/ListEditorSheet'
import SortControl from '@components/input/SortControl'
import ThemedTextInput from '@components/input/ThemedTextInput'
import { db } from '@db/db'
import { characterTags, tags } from '@db/schema'
import { AppSettings } from '@lib/constants/appSettings'
import { useLiveQueryAsync } from '@lib/hooks/liveQuery'
import { useCharacterSortStore } from '@lib/state/characters/sortStore'
import { Logger } from '@lib/state/logger'
import { TagHider } from '@lib/state/tagHider'
import { Theme } from '@lib/theme/themeManager'

type CharacterListHeaderProps = {
    resultLength: number
}

const CharacterListHeader: React.FC<CharacterListHeaderProps> = ({ resultLength }) => {
    const { t } = useTranslation()
    const [useTagHider, setUseTagHider] = useMMKVBoolean(AppSettings.UseTagHider)
    const { showSearch, setShowSearch, textFilter, setTextFilter, tagFilter, setTagFilter } =
        useCharacterSortStore(
            useShallow((state) => ({
                showSearch: state.showSearch,
                setShowSearch: state.setShowSearch,
                textFilter: state.textFilter,
                setTextFilter: state.setTextFilter,
                tagFilter: state.tagFilter,
                setTagFilter: state.setTagFilter,
            }))
        )

    const { color } = Theme.useTheme()
    const { sortBy, setSortBy, direction, setDirection } = useCharacterSortStore(
        useShallow((state) => ({
            sortBy: state.searchType,
            setSortBy: state.setSortBy,
            direction: state.searchOrder,
            setDirection: state.setSortDirection,
        }))
    )
    const [showTags, setShowTags] = useMMKVBoolean(AppSettings.ShowTags)
    const hiddenTags = TagHider.useHiddenTags()

    const { data } = useLiveQueryAsync(
        db
            .select({
                tag: tags.tag,
                tagCount: count(characterTags.tag_id),
            })
            .from(tags)
            .leftJoin(characterTags, eq(characterTags.tag_id, tags.id))
            .groupBy(tags.tag)
            .where(notInArray(tags.tag, hiddenTags)),
        {
            key: ['visible-tags', hiddenTags],
            watch: [{ table: 'tags' }, { table: 'character_tags' }],
        }
    )

    useFocusEffect(
        useCallback(() => {
            if (!showSearch) return
            const handler = BackHandler.addEventListener('hardwareBackPress', () => {
                setTextFilter('')
                setShowSearch(false)
                return true
            })
            return () => handler.remove()
        }, [setShowSearch, setTextFilter, showSearch])
    )

    if (resultLength === 0 && !showSearch) return

    return (
        <>
            <View
                style={{
                    flexDirection: 'row',
                    justifyContent: 'space-between',
                    paddingLeft: 16,
                    paddingRight: 8,
                    paddingBottom: 12,
                }}>
                <SortControl
                    options={[
                        { value: 'modified', label: t('character.list.sort.recent') },
                        { value: 'name', label: t('character.list.columns.name') },
                    ]}
                    value={sortBy}
                    onChange={setSortBy}
                    direction={direction}
                    onToggleDirection={() => setDirection(direction === 'asc' ? 'desc' : 'asc')}
                />
                <View
                    style={{
                        flexDirection: 'row',
                        columnGap: 12,
                    }}>
                    <IconButton
                        iconName="tag"
                        variant="tertiary"
                        onPress={() => {
                            setShowTags(!showTags)
                            if (showTags && tagFilter.length > 0) {
                                setTagFilter([])
                            }
                        }}
                        iconStyle={{
                            color: showTags ? color.text._100 : color.text._700,
                        }}
                    />
                    <IconButton
                        variant="tertiary"
                        iconName={showSearch ? 'close' : { family: 'material', name: 'search' }}
                        onPress={() => {
                            setShowSearch(!showSearch)
                        }}
                        iconSize={24}
                        delayLongPress={5000}
                        onLongPress={() => {
                            setUseTagHider(!useTagHider)
                            Logger.infoToast(
                                t(
                                    !useTagHider
                                        ? 'character.list.messages.hiderEnabled'
                                        : 'character.list.messages.hiderDisabled'
                                )
                            )
                        }}
                    />
                </View>
            </View>

            <Animated.View
                collapsable={false}
                layout={LinearTransition.duration(200)}
                style={{ overflow: 'hidden' }}>
                {showSearch && (
                    <Animated.View
                        entering={FadeIn.duration(150)}
                        exiting={FadeOut.duration(100)}
                        style={{ paddingHorizontal: 12, paddingBottom: 8, rowGap: 8 }}>
                        {showTags && data.length > 0 && (
                            <ListEditorSheet
                                suggestions={[...data]
                                    .sort((a, b) => b.tagCount - a.tagCount)
                                    .map((item) => item.tag)}
                                title={t('character.list.search.byTags')}
                                value={tagFilter}
                                onChangeValue={setTagFilter}
                                keyExtractor={(item) => item}
                                labelExtractor={(item) => item}
                                commitMode="immediate"
                                previewNumber={3}
                            />
                        )}
                        <ThemedTextInput
                            label={t('character.list.search.byName')}
                            value={textFilter}
                            onChangeText={setTextFilter}
                            style={{
                                color: resultLength === 0 ? color.text._700 : color.text._100,
                            }}
                            placeholder={t('common.placeholders.name')}
                        />
                        {(textFilter || tagFilter.length > 0) && (
                            <Text
                                style={{
                                    marginTop: 8,
                                    color: color.text._400,
                                }}>
                                {t('common.labels.results')}: {resultLength}
                            </Text>
                        )}
                    </Animated.View>
                )}
            </Animated.View>
        </>
    )
}

export default CharacterListHeader
