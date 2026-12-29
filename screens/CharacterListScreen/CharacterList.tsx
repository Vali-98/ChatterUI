import { usePathname } from 'expo-router'
import { useRef } from 'react'
import { View } from 'react-native'
import Animated, { LinearTransition } from 'react-native-reanimated'
import { useShallow } from 'zustand/react/shallow'

import DownloadNotice from '@components/downloads/DownloadNotice'
import GuideHost from '@components/guides/GuideHost'
import GuideTarget from '@components/guides/GuideTarget'
import ActivityMenu from '@components/views/ActivityMenu'
import Drawer from '@components/views/Drawer'
import HeaderButton from '@components/views/HeaderButton'
import HeaderTitle from '@components/views/HeaderTitle'
import OperationNotices from '@components/views/OperationNotices'
import { useLiveQueryAsync } from '@lib/hooks/liveQuery'
import { Characters } from '@lib/state/characters'
import { useCharacterSortStore } from '@lib/state/characters/sortStore'
import { TagHider } from '@lib/state/tagHider'

import CharacterListHeader from './CharacterListHeader'
import CharacterListing from './CharacterListing'
import CharacterNewMenu from './CharacterNewMenu'
import CharactersEmpty from './CharactersEmpty'
import CharactersSearchEmpty from './CharactersSearchEmpty'

const CharacterList: React.FC = () => {
    const navigationPendingRef = useRef(false)
    const { sortBy, sortDirection, tagFilter, textFilter } = useCharacterSortStore(
        useShallow((state) => ({
            sortBy: state.searchType,
            sortDirection: state.searchOrder,
            tagFilter: state.tagFilter,
            textFilter: state.textFilter,
        }))
    )
    const hiddenTags = TagHider.useHiddenTags()
    const path = usePathname()
    const { data, updatedAt } = useLiveQueryAsync(
        Characters.db.live.cardIds({
            type: 'character',
            sortBy: sortBy,
            sortDirection: sortDirection,
            searchText: textFilter,
            includedTags: tagFilter,
            hiddenTags: hiddenTags,
        }),
        {
            key: ['character-list-ids', sortBy, sortDirection, textFilter, tagFilter, hiddenTags],
            enabled: path === '/',
            watch: [{ table: 'characters' }, { table: 'character_tags' }, { table: 'tags' }],
        }
    )

    // do not render when not shown, optimizes some rerenders
    const settingsOpen = Drawer.useDrawerStore((state) => !!state.values[Drawer.ID.SETTINGS])
    if (path !== '/') return

    return (
        <View style={{ flex: 1, paddingTop: 8 }}>
            <GuideHost id="main-ui" enabled={!settingsOpen} />
            <HeaderTitle />
            <HeaderButton
                headerLeft={() => (
                    <GuideTarget id="main.menu">
                        <Drawer.Button drawerID={Drawer.ID.SETTINGS} />
                    </GuideTarget>
                )}
                headerRight={() => (
                    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                        <ActivityMenu>
                            <OperationNotices />
                            <DownloadNotice />
                        </ActivityMenu>
                        <GuideTarget id="main.import">
                            <CharacterNewMenu navigationPendingRef={navigationPendingRef} />
                        </GuideTarget>
                    </View>
                )}
            />

            <CharacterListHeader resultLength={data.length} />
            <GuideTarget
                id="main.characters"
                style={{ flex: 1 }}
                layout={LinearTransition.duration(200)}>
                <Animated.FlatList
                    itemLayoutAnimation={LinearTransition}
                    showsVerticalScrollIndicator={false}
                    ItemSeparatorComponent={() => <View style={{ height: 16 }} />}
                    data={data}
                    keyExtractor={(item) => item.id.toString()}
                    renderItem={({ item }) => (
                        <CharacterListing
                            characterId={item.id}
                            navigationPendingRef={navigationPendingRef}
                        />
                    )}
                    windowSize={5}
                    ListEmptyComponent={() =>
                        updatedAt &&
                        (textFilter || tagFilter.length > 0 || hiddenTags.length > 0 ? (
                            <CharactersSearchEmpty />
                        ) : (
                            <CharactersEmpty />
                        ))
                    }
                />
            </GuideTarget>
        </View>
    )
}

export default CharacterList
