import { useTranslation } from 'react-i18next'
import { View } from 'react-native'

import SettingsPage from '@components/settings/SettingsPage'
import TText from '@components/text/TText'
import { closed_testing_user_list } from '@lib/constants/names'

const AcknowledgementsScreen = () => {
    const { t } = useTranslation()
    const name_list = [...closed_testing_user_list].sort().join(', ')
    return (
        <SettingsPage title={t('about.acknowledgements.title')}>
            <View style={{ gap: 32, paddingVertical: 16 }}>
                <View style={{ gap: 12 }}>
                    <TText size={20} style={{ fontWeight: '500' }}>
                        {t('about.acknowledgements.firstTitle')}
                    </TText>
                    <TText size={16} color="300" style={{ lineHeight: 24 }}>
                        {t('about.acknowledgements.firstText', {
                            list: name_list,
                        })}
                    </TText>
                </View>
                <View style={{ gap: 12 }}>
                    <TText size={20} style={{ fontWeight: '500' }}>
                        {t('about.acknowledgements.secondTitle')}
                    </TText>
                    <TText size={16} color="300" style={{ lineHeight: 24 }}>
                        {t('about.acknowledgements.secondText')}
                    </TText>
                </View>
            </View>
        </SettingsPage>
    )
}

export default AcknowledgementsScreen
