import { getCpuFeatures } from '@vali98/react-native-cpu-info'
import { randomUUID } from 'expo-crypto'
import { useRouter } from 'expo-router'
import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

import ListButton from '@components/buttons/ListButton'
import ThemedButton from '@components/buttons/ThemedButton'
import ThemedIcon from '@components/icons/ThemedIcon'
import ThemedTextInput from '@components/input/ThemedTextInput'
import TText from '@components/text/TText'
import Alert from '@components/views/Alert'
import BottomSheet, { BottomSheetHeader, useBottomSheetRef } from '@components/views/BottomSheet'
import { EdgeFadeFlatList } from '@components/views/EdgeFade'
import HeaderTitle from '@components/views/HeaderTitle'
import ThemedSpinner from '@components/views/ThemedSpinner'
import { AppDirectory } from '@lib/constants/directories'
import { useModelBrowserStore } from '@lib/downloads/browserStore'
import {
    fetchRepositories,
    fetchFiles,
    searchRepositories,
    repositoryFiles,
    fileDownloadUrl,
    isSplitFile,
    type BrowserFile,
    type BrowserRepository,
} from '@lib/downloads/huggingFace'
import { startDownload } from '@lib/downloads/manager'
import { downloadModel, getDeviceMemory } from '@lib/downloads/models'
import { useDownloadStore } from '@lib/downloads/store'
import { Logger } from '@lib/state/logger'
import { GGMLNameMap, GGMLType, fileSidecar } from '@lib/state/models/ggml'
import { Theme } from '@lib/theme/themeManager'
import { FileOperations, readableFileSize } from '@lib/utils/file'

const quantNames = Object.entries(GGMLNameMap)
    .filter(([type]) => ![GGMLType.UNKNOWN, GGMLType.LLAMA_FTYPE_GUESSED].includes(Number(type)))
    .map(([, name]) => name)
    .sort((a, b) => b.length - a.length)
// eslint-disable-next-line i18next/no-literal-string -- filename matching pattern
const quantPattern = new RegExp(`(?:^|[._-])(${quantNames.join('|')})(?=[._-]|$)`, 'i')
const fileQuant = (name: string) => name.split('/').pop()?.match(quantPattern)?.[1].toUpperCase()

function useBrowserPage<T>(
    url: string | undefined,
    load: (url: string, signal: AbortSignal) => Promise<{ items: T[]; next?: string }>
) {
    const [attempt, setAttempt] = useState(0)
    const request = useMemo(() => ({ url, attempt }), [url, attempt])
    const [result, setResult] = useState<{
        request: typeof request
        items: T[]
        next?: string
        error?: boolean
        pageError?: boolean
    }>()
    const [page, setPage] = useState<{ url: string; request: typeof request }>()
    useEffect(() => {
        if (!request.url) return
        const controller = new AbortController()
        const timer = setTimeout(() => {
            load(request.url!, controller.signal).then(
                (data) => {
                    if (!controller.signal.aborted) setResult({ request, ...data })
                },
                () => {
                    if (!controller.signal.aborted) setResult({ request, items: [], error: true })
                }
            )
        }, 350)
        return () => {
            clearTimeout(timer)
            controller.abort()
        }
    }, [request, load])
    useEffect(() => {
        if (!page || page.request !== request || !request.url) return
        const controller = new AbortController()
        load(page.url, controller.signal).then(
            (data) => {
                if (controller.signal.aborted) return
                setResult((previous) =>
                    previous?.request === request
                        ? {
                              request,
                              items: [...previous.items, ...data.items],
                              next: data.next,
                          }
                        : previous
                )
                setPage(undefined)
            },
            () => {
                if (!controller.signal.aborted) {
                    setResult((previous) =>
                        previous?.request === request ? { ...previous, pageError: true } : previous
                    )
                    setPage(undefined)
                }
            }
        )
        return () => controller.abort()
    }, [page, request, load])
    const current = result?.request === request ? result : undefined
    return {
        items: current?.items ?? [],
        loading: !!url && !current,
        error: current?.error,
        pageError: current?.pageError,
        next: current?.next,
        loadingMore: page?.request === request,
        retry: () => setAttempt((value) => value + 1),
        more: () => {
            if (current?.next && page?.request !== request) setPage({ url: current.next, request })
        },
    }
}

const ModelBrowserScreen = () => {
    const { t } = useTranslation()
    const router = useRouter()
    const { color, spacing, iconSize, fontSize } = Theme.useTheme()
    const search = useModelBrowserStore((state) => state.search)
    const setSearch = useModelBrowserStore((state) => state.setSearch)
    const [repository, setRepository] = useState<BrowserRepository>()
    const [selectedFile, setSelectedFile] = useState<BrowserFile>()
    const [fileSearch, setFileSearch] = useState('')
    const [dotprod, setDotprod] = useState(false)
    const [memory] = useState(getDeviceMemory)
    const [showOtherQuants, setShowOtherQuants] = useState(false)
    useEffect(() => {
        let active = true
        getCpuFeatures().then(
            (features) => {
                if (active) setDotprod(features.dotprod)
            },
            () => {}
        )
        return () => {
            active = false
        }
    }, [])
    const sheet = useBottomSheetRef()
    const repositories = useBrowserPage(
        search.trim() ? searchRepositories(search.trim()) : undefined,
        fetchRepositories
    )
    const repositoryPage = useBrowserPage(
        repository ? repositoryFiles(repository.id) : undefined,
        fetchFiles
    )
    const isTooLarge = (bytes: number) => memory > 0 && bytes > memory * 0.6
    const startSelectedDownload = () => {
        if (!repository || !selectedFile || isSplitFile(selectedFile.name)) return
        try {
            const url = fileDownloadUrl(repository.id, selectedFile)
            const downloads = useDownloadStore.getState().downloads
            const existing = downloads.find((item) => item.url === url)
            if (existing) {
                startDownload({ name: existing.name, url, destination: existing.destination })
            } else {
                let filename = selectedFile.name.split('/').pop()!
                const destination = AppDirectory.ModelPath + encodeURIComponent(filename)
                if (
                    FileOperations.fileExists(destination) ||
                    downloads.some((item) => item.destination === destination)
                )
                    filename = `${filename.slice(0, -5)}-${randomUUID()}.gguf`
                downloadModel(url, filename)
            }
            sheet.current?.close()
            router.back()
        } catch (error) {
            Logger.errorToast(t('downloads.failed'), error)
        }
    }
    const confirmDownload = () => {
        if (!selectedFile) return
        if (!isTooLarge(selectedFile.sizeBytes)) {
            startSelectedDownload()
            return
        }
        Alert.alert({
            title: t('model.browser.largeDownloadTitle'),
            description: t('model.browser.largeDownloadDescription'),
            buttons: [
                {
                    label: t('model.browser.downloadAnyway'),
                    type: 'warning',
                    onPress: startSelectedDownload,
                },
                { label: t('common.actions.cancel') },
            ],
        })
    }
    const rows = repositories.items
    const matchingFiles = repositoryPage.items.filter((file) =>
        file.name.toLowerCase().includes(fileSearch.trim().toLowerCase())
    )
    const preferred = (file: BrowserFile) =>
        !fileSidecar(file.name) &&
        [
            GGMLNameMap[GGMLType.LLAMA_FTYPE_MOSTLY_Q4_0],
            GGMLNameMap[GGMLType.LLAMA_FTYPE_MOSTLY_Q4_K_M],
        ].includes(fileQuant(file.name) ?? '')
    const preferredFiles = matchingFiles.filter(preferred)
    const hidingOthers = dotprod && !showOtherQuants && preferredFiles.length > 0
    const files = hidingOthers ? preferredFiles : matchingFiles
    const sizeColor = (bytes: number) =>
        !memory
            ? color.text._400
            : isTooLarge(bytes)
              ? color.error._500
              : bytes <= memory * 0.4
                ? color.primary._500
                : color.warning._500
    const filesFooter = (
        <View style={{ gap: 12 }}>
            {hidingOthers && matchingFiles.length > preferredFiles.length && (
                <ThemedButton
                    label={t('common.actions.more')}
                    onPress={() => setShowOtherQuants(true)}
                />
            )}
            {repositoryPage.next && (
                <ThemedButton
                    label={t(
                        repositoryPage.pageError ? 'common.actions.tryAgain' : 'common.actions.more'
                    )}
                    onPress={repositoryPage.more}
                    disabled={repositoryPage.loadingMore}
                />
            )}
        </View>
    )
    return (
        <SafeAreaView
            edges={['bottom']}
            style={{ flex: 1, paddingHorizontal: spacing.xl, paddingTop: spacing.l, gap: 12 }}>
            <HeaderTitle title={t('model.browser.title')} />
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
                data={rows}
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
                    <View
                        style={{
                            flex: 1,
                            alignItems: 'center',
                            justifyContent: 'center',
                            paddingVertical: 24,
                            gap: spacing.xl,
                        }}>
                        <ThemedIcon
                            iconName={{
                                family: 'material',
                                name: repositories.error
                                    ? 'error-outline'
                                    : repositories.loading
                                      ? 'cloud-download'
                                      : search.trim()
                                        ? 'search-off'
                                        : 'search',
                            }}
                            size={iconSize.empty}
                            color={color.text._700}
                        />
                        <TText
                            color="700"
                            size={fontSize.l}
                            style={{ textAlign: 'center', fontStyle: 'italic' }}>
                            {t(
                                repositories.loading
                                    ? 'model.browser.loading'
                                    : repositories.error
                                      ? 'model.browser.error'
                                      : search.trim()
                                        ? 'model.browser.empty'
                                        : 'model.browser.enterSearch'
                            )}
                        </TText>
                        {repositories.loading && <ThemedSpinner />}
                        {repositories.error && (
                            <ThemedButton
                                label={t('common.actions.tryAgain')}
                                onPress={repositories.retry}
                            />
                        )}
                    </View>
                }
                renderItem={({ item }) => (
                    <ListButton
                        active={false}
                        onPress={() => {
                            setRepository(item)
                            setSelectedFile(undefined)
                            setFileSearch('')
                            setShowOtherQuants(false)
                            sheet.current?.open()
                        }}
                        style={{
                            paddingHorizontal: 16,
                            paddingVertical: 16,
                            alignItems: 'center',
                            gap: 12,
                        }}>
                        <View style={{ flex: 1, gap: 6 }}>
                            <TText color="400" size={12}>
                                {item.id.split('/')[0]}
                            </TText>
                            <TText size={16}>{item.id.split('/').slice(1).join('/')}</TText>
                            <TText size={12} color="400">
                                {t('model.browser.downloadCount', { count: item.downloads })}
                            </TText>
                        </View>
                        <ThemedIcon iconName="right" size={16} color={color.text._400} />
                    </ListButton>
                )}
            />
            <BottomSheet
                ref={sheet}
                sheetStyle={{ height: '85%', maxHeight: '85%' }}
                bodyContainerStyle={{
                    flex: 1,
                    minHeight: 0,
                    paddingHorizontal: 16,
                    paddingVertical: 16,
                    gap: 12,
                }}>
                <BottomSheetHeader
                    title={repository?.id.split('/').slice(1).join('/')}
                    description={repository?.id.split('/')[0]}
                />
                <ThemedTextInput
                    value={fileSearch}
                    onChangeText={setFileSearch}
                    placeholder={t('model.browser.filterFiles')}
                    autoCapitalize="none"
                    autoCorrect={false}
                />
                <EdgeFadeFlatList
                    containerStyle={{ flex: 1, minHeight: 0 }}
                    style={{ flex: 1 }}
                    keyboardShouldPersistTaps="handled"
                    contentContainerStyle={{ gap: 8, paddingBottom: 12 }}
                    data={files}
                    ListFooterComponent={filesFooter}
                    keyExtractor={(file) => file.name}
                    ListEmptyComponent={
                        <View style={{ gap: 12 }}>
                            <TText color="400">
                                {t(
                                    repositoryPage.loading
                                        ? 'model.browser.loading'
                                        : repositoryPage.error
                                          ? 'model.browser.error'
                                          : 'model.browser.emptyFiles'
                                )}
                            </TText>
                            {repositoryPage.error && (
                                <ThemedButton
                                    label={t('common.actions.tryAgain')}
                                    onPress={repositoryPage.retry}
                                />
                            )}
                        </View>
                    }
                    renderItem={({ item }) => (
                        <ListButton
                            active={selectedFile?.name === item.name}
                            onPress={() => setSelectedFile(item)}
                            style={{
                                paddingHorizontal: 12,
                                paddingVertical: 14,
                                alignItems: 'center',
                                gap: 12,
                            }}>
                            <View style={{ flex: 1, gap: 6 }}>
                                <TText>{item.name}</TText>
                                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                                    {fileSidecar(item.name) && (
                                        <TText
                                            size={12}
                                            color="400"
                                            style={{
                                                borderRadius: 999,
                                                borderWidth: 1,
                                                borderColor: color.neutral._400,
                                                paddingHorizontal: 8,
                                                paddingVertical: 3,
                                            }}>
                                            {fileSidecar(item.name)?.toUpperCase()}
                                        </TText>
                                    )}
                                    {fileQuant(item.name) && (
                                        <TText
                                            size={12}
                                            style={{
                                                borderRadius: 999,
                                                borderWidth: 1,
                                                borderColor:
                                                    dotprod && preferred(item)
                                                        ? color.primary._500
                                                        : color.neutral._400,
                                                color:
                                                    dotprod && preferred(item)
                                                        ? color.primary._500
                                                        : color.text._400,
                                                paddingHorizontal: 8,
                                                paddingVertical: 3,
                                            }}>
                                            {fileQuant(item.name)}
                                        </TText>
                                    )}
                                    <TText
                                        size={12}
                                        style={{
                                            borderRadius: 999,
                                            borderWidth: 1,
                                            borderColor: sizeColor(item.sizeBytes),
                                            color: sizeColor(item.sizeBytes),
                                            paddingHorizontal: 8,
                                            paddingVertical: 3,
                                        }}>
                                        {readableFileSize(item.sizeBytes)}
                                    </TText>
                                </View>
                            </View>
                            {selectedFile?.name === item.name && (
                                <ThemedIcon iconName="check" size={18} />
                            )}
                        </ListButton>
                    )}
                />
                {selectedFile && isSplitFile(selectedFile.name) && (
                    <TText size={12} style={{ color: color.warning._500 }}>
                        {t('model.browser.splitUnsupported')}
                    </TText>
                )}
                <ThemedButton
                    disabled={!selectedFile || isSplitFile(selectedFile.name)}
                    onPress={confirmDownload}
                    label={
                        selectedFile
                            ? `${t('common.actions.download')} · ${readableFileSize(selectedFile.sizeBytes)}`
                            : t('common.actions.download')
                    }
                    iconName="download"
                />
            </BottomSheet>
        </SafeAreaView>
    )
}
export default ModelBrowserScreen
