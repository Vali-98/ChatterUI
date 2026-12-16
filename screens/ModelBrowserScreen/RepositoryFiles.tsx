import { getCpuFeatures } from '@vali98/react-native-cpu-info'
import { useRouter } from 'expo-router'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { View } from 'react-native'

import ThemedButton from '@components/buttons/ThemedButton'
import ThemedTextInput from '@components/input/ThemedTextInput'
import TText from '@components/text/TText'
import Alert from '@components/views/Alert'
import BottomSheet, { BottomSheetHeader, type BottomSheetRef } from '@components/views/BottomSheet'
import { EdgeFadeFlatList } from '@components/views/EdgeFade'
import { isModelTooLarge, isPreferredFile, startBrowserDownload } from '@lib/downloads/browser'
import {
    fetchFiles,
    repositoryFiles,
    isSplitFile,
    type BrowserFile,
    type BrowserRepository,
} from '@lib/downloads/huggingFace'
import { getDeviceMemory } from '@lib/downloads/models'
import { useBrowserPage } from '@lib/hooks/useBrowserPage'
import { Logger } from '@lib/state/logger'
import { Theme } from '@lib/theme/themeManager'
import { readableFileSize } from '@lib/utils/file'

import ModelFileItem from './ModelFileItem'

const RepositoryFiles = ({
    ref,
    repository,
    onClose,
}: {
    ref: BottomSheetRef
    repository: BrowserRepository
    onClose: () => void
}) => {
    const { t } = useTranslation()
    const router = useRouter()
    const { color } = Theme.useTheme()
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

    const repositoryPage = useBrowserPage(repositoryFiles(repository.id), fetchFiles)
    const startSelectedDownload = () => {
        if (!selectedFile || isSplitFile(selectedFile.name)) return
        try {
            startBrowserDownload(repository.id, selectedFile)
            ref.current?.close()
            router.back()
        } catch (error) {
            Logger.errorToast(t('downloads.failed'), error)
        }
    }
    const confirmDownload = () => {
        if (!selectedFile) return
        if (!isModelTooLarge(selectedFile.sizeBytes, memory)) {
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
    const matchingFiles = repositoryPage.items.filter((file) =>
        file.name.toLowerCase().includes(fileSearch.trim().toLowerCase())
    )
    const preferredFiles = matchingFiles.filter(isPreferredFile)
    const hidingOthers = dotprod && !showOtherQuants && preferredFiles.length > 0
    const files = hidingOthers ? preferredFiles : matchingFiles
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
        <BottomSheet
            ref={ref}
            onClose={onClose}
            sheetStyle={{ height: '85%', maxHeight: '85%' }}
            bodyContainerStyle={{
                flex: 1,
                minHeight: 0,
                paddingHorizontal: 16,
                paddingVertical: 16,
                gap: 12,
            }}>
            <BottomSheetHeader
                title={repository.id.split('/').slice(1).join('/')}
                description={repository.id.split('/')[0]}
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
                    <ModelFileItem
                        item={item}
                        selected={selectedFile?.name === item.name}
                        onPress={() => setSelectedFile(item)}
                        dotprod={dotprod}
                        memory={memory}
                    />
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
    )
}
export default RepositoryFiles
