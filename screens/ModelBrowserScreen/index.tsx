import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { SafeAreaView } from 'react-native-safe-area-context'

import { useBottomSheetRef } from '@components/views/BottomSheet'
import HeaderTitle from '@components/views/HeaderTitle'
import type { BrowserRepository } from '@lib/downloads/huggingFace'
import { Theme } from '@lib/theme/themeManager'

import RepositoryFiles from './RepositoryFiles'
import RepositoryList from './RepositoryList'

const ModelBrowserScreen = () => {
    const { t } = useTranslation()
    const { spacing } = Theme.useTheme()
    const [repository, setRepository] = useState<BrowserRepository>()
    const sheet = useBottomSheetRef()
    useEffect(() => {
        if (repository) sheet.current?.open()
    }, [repository, sheet])
    return (
        <SafeAreaView
            edges={['bottom']}
            style={{ flex: 1, paddingHorizontal: spacing.xl, paddingTop: spacing.l, gap: 12 }}>
            <HeaderTitle title={t('model.browser.title')} />
            <RepositoryList onSelect={setRepository} />
            {repository && (
                <RepositoryFiles
                    ref={sheet}
                    repository={repository}
                    onClose={() => setRepository(undefined)}
                />
            )}
        </SafeAreaView>
    )
}
export default ModelBrowserScreen
