import { useTranslation } from 'react-i18next'
import { Text, View } from 'react-native'
import { useMMKVBoolean } from 'react-native-mmkv'

import appConfig from '@appconfig'
import SupportButton from '@components/buttons/SupportButton'
import GuideHost from '@components/guides/GuideHost'
import GuideTarget from '@components/guides/GuideTarget'
import Drawer from '@components/views/Drawer'
import { AppSettings } from '@lib/constants/appSettings'
import { Theme } from '@lib/theme/ThemeManager'

import AppModeToggle from './AppModeToggle'
import RouteList from './RouteList'
import UserInfo from './UserInfo'

const SettingsDrawer = () => {
    const { t } = useTranslation()
    const { color, spacing } = Theme.useTheme()
    const [devMode] = useMMKVBoolean(AppSettings.DevMode)

    return (
        <Drawer.Body
            drawerID={Drawer.ID.SETTINGS}
            drawerStyle={{
                width: '60%',
                paddingBottom: spacing.xl,
            }}>
            <GuideHost id="main-drawer" />
            <GuideTarget id="drawer.persona">
                <UserInfo />
            </GuideTarget>
            <View style={{ paddingBottom: 8, paddingHorizontal: 4 }}>
                <GuideTarget id="drawer.appMode">
                    <AppModeToggle />
                </GuideTarget>
            </View>
            <GuideTarget id="drawer.options" style={{ flex: 1 }}>
                <RouteList />
            </GuideTarget>
            <Text
                style={{
                    alignSelf: 'center',
                    color: color.text._300,
                    marginTop: spacing.l,
                    marginBottom: spacing.xl2,
                }}>
                {(__DEV__ || devMode) && t('common.labels.devMode') + '\t'}
                {t('about.versionPrefix') + appConfig.expo.version}
            </Text>
            <View style={{ marginHorizontal: spacing.xl2 }}>
                <SupportButton />
            </View>
        </Drawer.Body>
    )
}

export default SettingsDrawer
