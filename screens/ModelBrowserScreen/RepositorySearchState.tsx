import { useTranslation } from 'react-i18next'
import { View } from 'react-native'

import ThemedButton from '@components/buttons/ThemedButton'
import ThemedIcon from '@components/icons/ThemedIcon'
import TText from '@components/text/TText'
import ThemedSpinner from '@components/views/ThemedSpinner'
import { Theme } from '@lib/theme/themeManager'

const states = {
    idle: { icon: 'search', translationKey: 'model.browser.enterSearch' },
    loading: { icon: 'cloud-download', translationKey: 'model.browser.loading' },
    empty: { icon: 'search-off', translationKey: 'model.browser.empty' },
    error: { icon: 'error-outline', translationKey: 'model.browser.error' },
} as const

const RepositorySearchState = ({
    status,
    onRetry,
}: {
    status: keyof typeof states
    onRetry: () => void
}) => {
    const { t } = useTranslation()
    const { color, spacing, iconSize, fontSize } = Theme.useTheme()
    const state = states[status]
    return (
        <View
            style={{
                flex: 1,
                alignItems: 'center',
                justifyContent: 'center',
                paddingVertical: 24,
                gap: spacing.xl,
            }}>
            <ThemedIcon
                iconName={{ family: 'material', name: state.icon }}
                size={iconSize.empty}
                color={color.text._700}
            />
            <TText
                color="700"
                size={fontSize.l}
                style={{ textAlign: 'center', fontStyle: 'italic' }}>
                {t(state.translationKey)}
            </TText>
            {status === 'loading' && <ThemedSpinner />}
            {status === 'error' && (
                <ThemedButton label={t('common.actions.tryAgain')} onPress={onRetry} />
            )}
        </View>
    )
}
export default RepositorySearchState
