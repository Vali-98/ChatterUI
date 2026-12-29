import { useTranslation } from 'react-i18next'
import { Linking, View } from 'react-native'
import type { Library } from 'react-native-legal'

import TText from '@components/text/TText'
import BottomSheet, { BottomSheetHeader, type BottomSheetRef } from '@components/views/BottomSheet'
import BottomSheetControls, { BottomSheetButton } from '@components/views/BottomSheetControls'
import { EdgeFadeScrollView } from '@components/views/EdgeFade'

// Reflow hard-wrapped license files for narrow screens; preserve paragraph breaks.
const formatLicenseText = (text: string) =>
    text
        .trim()
        .split(/\r?\n[\t ]*\r?\n/)
        .map((paragraph) =>
            paragraph
                .split(/\r?\n/)
                .map((line) => line.trim())
                .join(' ')
        )
        .join('\n\n')

const LicenseDetails = ({
    library,
    sheetRef,
    onClose,
}: {
    library?: Library
    sheetRef: BottomSheetRef
    onClose: () => void
}) => {
    const { t } = useTranslation()

    return (
        <BottomSheet
            ref={sheetRef}
            onClose={onClose}
            sheetStyle={{ maxHeight: '85%' }}
            bodyContainerStyle={{ paddingHorizontal: 20, paddingVertical: 16, gap: 16 }}>
            <BottomSheetHeader title={library?.name} description={library?.version} />
            <EdgeFadeScrollView
                containerStyle={{ flexShrink: 1 }}
                showsVerticalScrollIndicator={false}
                contentContainerStyle={{ paddingVertical: 8, gap: 24 }}>
                {library?.licenses.length ? (
                    library.licenses.map((license, index) => (
                        <View key={index} style={{ gap: 12 }}>
                            {license.name && (
                                <TText size={16} style={{ fontWeight: '500' }}>
                                    {license.name}
                                </TText>
                            )}
                            <TText selectable size={15} color="200" style={{ lineHeight: 24 }}>
                                {license.licenseContent
                                    ? formatLicenseText(license.licenseContent)
                                    : t('about.licenses.noText')}
                            </TText>
                        </View>
                    ))
                ) : (
                    <TText color="400">{t('about.licenses.noText')}</TText>
                )}
            </EdgeFadeScrollView>
            <BottomSheetControls>
                {library?.website && (
                    <BottomSheetButton
                        variant="tertiary"
                        label={t('about.licenses.website')}
                        onPress={() => Linking.openURL(library.website!)}
                    />
                )}
                <BottomSheetButton
                    label={t('common.actions.close')}
                    onPress={() => sheetRef.current?.close()}
                />
            </BottomSheetControls>
        </BottomSheet>
    )
}

export default LicenseDetails
