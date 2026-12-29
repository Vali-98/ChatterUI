import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ActivityIndicator, View } from 'react-native'
import type { Library } from 'react-native-legal'
import { SafeAreaView } from 'react-native-safe-area-context'

import appConfig from '@appconfig'
import appLicense from '@assets/licenses/chatterui.json'
import ListButton from '@components/buttons/ListButton'
import ThemedIcon from '@components/icons/ThemedIcon'
import TText from '@components/text/TText'
import { useBottomSheetRef } from '@components/views/BottomSheet'
import { EdgeFadeFlatList } from '@components/views/EdgeFade'
import HeaderTitle from '@components/views/HeaderTitle'
import { Logger } from '@lib/state/logger'
import { Theme } from '@lib/theme/themeManager'

import LicenseDetails from './LicenseDetails'
import { includeBundledNotices } from './notices'

const chatterUI: Library = { ...appLicense, version: appConfig.expo.version }

const LicensesScreen = () => {
    const { t } = useTranslation()
    const { color } = Theme.useTheme()
    const [libraries, setLibraries] = useState<Library[]>([])
    const [loading, setLoading] = useState(true)
    const [failed, setFailed] = useState(false)
    const [selected, setSelected] = useState<Library>()
    const sheetRef = useBottomSheetRef()

    useEffect(() => {
        async function loadLicenses() {
            try {
                const { ReactNativeLegal } = await import('react-native-legal')
                const result = await ReactNativeLegal.getLibrariesAsync()
                setLibraries(
                    includeBundledNotices(result.data).sort((a, b) => a.name.localeCompare(b.name))
                )
            } catch (error) {
                Logger.error(error)
                setFailed(true)
            } finally {
                setLoading(false)
            }
        }
        loadLicenses()
    }, [])

    return (
        <SafeAreaView edges={['bottom']} style={{ flex: 1 }}>
            <HeaderTitle title={t('about.licenses.title')} />
            <EdgeFadeFlatList
                containerStyle={{ flex: 1 }}
                contentContainerStyle={{ paddingHorizontal: 16, paddingVertical: 16 }}
                ItemSeparatorComponent={() => <View style={{ height: 8 }} />}
                data={[chatterUI, ...libraries]}
                keyExtractor={(item) => item.id}
                showsVerticalScrollIndicator={false}
                ListHeaderComponent={
                    loading ? (
                        <ActivityIndicator color={color.primary._500} style={{ padding: 16 }} />
                    ) : failed || libraries.length === 0 ? (
                        <TText color="400" style={{ paddingBottom: 16 }}>
                            {t(failed ? 'about.licenses.loadFailed' : 'about.licenses.empty')}
                        </TText>
                    ) : undefined
                }
                renderItem={({ item }) => {
                    const licenseTypes = [...new Set(item.licenses.map((license) => license.name))]
                        .filter(Boolean)
                        .join(', ')
                    const details = [item.version, licenseTypes].filter(Boolean).join(' · ')
                    return (
                        <ListButton
                            active={false}
                            style={{
                                paddingHorizontal: 16,
                                paddingVertical: 14,
                                columnGap: 12,
                                alignItems: 'center',
                            }}
                            onPress={() => {
                                setSelected(item)
                                sheetRef.current?.open()
                            }}>
                            <View style={{ flex: 1, gap: 4 }}>
                                <TText size={16}>{item.name}</TText>
                                {details && <TText color="400">{details}</TText>}
                            </View>
                            <ThemedIcon iconName="right" size={14} color={color.text._400} />
                        </ListButton>
                    )
                }}
            />
            <LicenseDetails
                library={selected}
                sheetRef={sheetRef}
                onClose={() => setSelected(undefined)}
            />
        </SafeAreaView>
    )
}

export default LicensesScreen
