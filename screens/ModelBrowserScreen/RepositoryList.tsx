import { useTranslation } from 'react-i18next'

import ThemedButton from '@components/buttons/ThemedButton'
import ThemedTextInput from '@components/input/ThemedTextInput'
import { EdgeFadeFlatList } from '@components/views/EdgeFade'
import ThemedSpinner from '@components/views/ThemedSpinner'
import { useModelBrowserStore } from '@lib/downloads/browserStore'
import {
    fetchRepositories,
    searchRepositories,
    type BrowserRepository,
} from '@lib/downloads/huggingFace'
import { useBrowserPage } from '@lib/hooks/useBrowserPage'

import RepositoryItem from './RepositoryItem'
import RepositorySearchState from './RepositorySearchState'

const RepositoryList = ({ onSelect }: { onSelect: (repository: BrowserRepository) => void }) => {
    const { t } = useTranslation()
    const search = useModelBrowserStore((state) => state.search)
    const setSearch = useModelBrowserStore((state) => state.setSearch)
    const repositories = useBrowserPage(
        search.trim() ? searchRepositories(search.trim()) : undefined,
        fetchRepositories
    )
    return (
        <>
            <ThemedTextInput
                placeholder={t('model.browser.search')}
                value={search}
                onChangeText={setSearch}
                autoCapitalize="none"
                autoCorrect={false}
                returnKeyType="search"
            />
            <EdgeFadeFlatList
                containerStyle={{ flex: 1 }}
                contentContainerStyle={{ flexGrow: 1, gap: 12, paddingBottom: 16 }}
                data={repositories.items}
                onEndReached={() => {
                    if (!repositories.pageError) repositories.more()
                }}
                onEndReachedThreshold={0.5}
                ListFooterComponent={
                    repositories.loadingMore ? (
                        <ThemedSpinner />
                    ) : repositories.pageError ? (
                        <ThemedButton
                            label={t('common.actions.tryAgain')}
                            onPress={repositories.more}
                        />
                    ) : undefined
                }
                keyExtractor={(repo) => repo.id}
                ListEmptyComponent={
                    <RepositorySearchState
                        status={
                            repositories.error
                                ? 'error'
                                : repositories.loading
                                  ? 'loading'
                                  : search.trim()
                                    ? 'empty'
                                    : 'idle'
                        }
                        onRetry={repositories.retry}
                    />
                }
                renderItem={({ item }) => (
                    <RepositoryItem item={item} onPress={() => onSelect(item)} />
                )}
            />
        </>
    )
}
export default RepositoryList
