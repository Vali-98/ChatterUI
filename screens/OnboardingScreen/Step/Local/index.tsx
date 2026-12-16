import { useEffect, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { ScrollView } from 'react-native'
import Animated, { FadeInUp } from 'react-native-reanimated'

import TText from '@components/text/TText'
import { useLiveQueryAsync } from '@lib/hooks/liveQuery'
import { useOnboardingStore } from '@lib/onboarding/store'
import { Model } from '@lib/state/models'
import { fileSidecar } from '@lib/state/models/ggml'
import { FileOperations } from '@lib/utils/file'

import ModelSetup from './ModelSetup'

const Local = () => {
    const { t } = useTranslation()
    const setModels = useOnboardingStore((state) => state.setModels)
    const { data: models } = useLiveQueryAsync(Model.db.live.models(), {
        key: ['onboarding-models'],
        watch: [
            { table: 'model_data' },
            { table: 'model_mmproj_links' },
            { table: 'model_draft_links' },
        ],
    })
    const availableModels = useMemo(
        () =>
            models.filter(
                (item) =>
                    !Model.isInitialEntry(item) &&
                    fileSidecar(item.file) !== 'mtp' &&
                    FileOperations.fileExists(item.file_path)
            ),
        [models]
    )
    useEffect(() => {
        setModels(availableModels)
    }, [availableModels, setModels])
    const ready = availableModels.length > 0
    return (
        <ScrollView
            style={{ flex: 1 }}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{
                flexGrow: 1,
                paddingHorizontal: 24,
                paddingTop: 36,
                paddingBottom: 24,
                justifyContent: ready ? 'center' : 'flex-start',
            }}>
            <Animated.View
                entering={FadeInUp.duration(250)}
                style={{
                    gap: 24,
                    width: '100%',
                    maxWidth: 520,
                    alignSelf: 'center',
                }}>
                {!ready && (
                    <TText size={28} style={{ fontWeight: '600' }}>
                        {t('onboarding.localSetup')}
                    </TText>
                )}
                <ModelSetup models={availableModels} />
            </Animated.View>
        </ScrollView>
    )
}
export default Local
