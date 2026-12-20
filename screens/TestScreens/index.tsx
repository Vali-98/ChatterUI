import { useRouter } from 'expo-router'
import { SafeAreaView } from 'react-native-safe-area-context'

import ListButton from '@components/buttons/ListButton'
import ThemedIcon, { type IconName } from '@components/icons/ThemedIcon'
import TText from '@components/text/TText'
import Drawer from '@components/views/Drawer'
import { EdgeFadeFlatList } from '@components/views/EdgeFade'
import HeaderTitle from '@components/views/HeaderTitle'
import { onboardingGuideIds } from '@lib/guides/definitions'
import { useGuideState } from '@lib/guides/state'
import { useOnboardingStore } from '@lib/onboarding/store'
import { Theme } from '@lib/theme/themeManager'

const TestScreens = () => {
    const { color } = Theme.useTheme()
    const router = useRouter()
    const replayGuides = useGuideState((state) => state.replay)
    const restartOnboarding = useOnboardingStore((state) => state.restart)
    const setShow = Drawer.useDrawerStore((state) => state.setShow)
    const returnHome = (prepare: () => void) => {
        setShow(Drawer.ID.SETTINGS, false)
        setShow(Drawer.ID.CHATLIST, false)
        prepare()
        if (router.canDismiss()) router.dismissAll()
        router.replace('/')
    }
    const items: { id: string; label: string; iconName: IconName; onPress: () => void }[] = [
        {
            id: 'database',
            label: 'Database',
            iconName: 'database',
            onPress: () => router.push('/testScreens/database'),
        },
        {
            id: 'components',
            label: 'Components',
            iconName: 'appstore',
            onPress: () => router.push('/testScreens/components'),
        },
        {
            id: 'colours',
            label: 'Colors',
            iconName: 'bg-colors',
            onPress: () => router.push('/testScreens/colours'),
        },
        {
            id: 'markdown',
            label: 'Markdown',
            iconName: 'file-markdown',
            onPress: () => router.push('/testScreens/markdown'),
        },
        {
            id: 'onboarding',
            label: 'Restart onboarding',
            iconName: 'rocket',
            onPress: () => returnHome(restartOnboarding),
        },
        {
            id: 'guides',
            label: 'Replay interface guides',
            iconName: 'bulb',
            onPress: () => returnHome(() => replayGuides(onboardingGuideIds)),
        },
    ]
    return (
        <SafeAreaView edges={['bottom']} style={{ flex: 1 }}>
            <HeaderTitle title="[DEV] Test Screens" />
            <EdgeFadeFlatList
                containerStyle={{ flex: 1 }}
                contentContainerStyle={{ paddingHorizontal: 16, paddingVertical: 16, rowGap: 8 }}
                data={items}
                keyExtractor={(item) => item.id}
                renderItem={({ item }) => (
                    <ListButton
                        active={false}
                        onPress={item.onPress}
                        style={{
                            paddingHorizontal: 16,
                            paddingVertical: 14,
                            columnGap: 12,
                            alignItems: 'center',
                        }}>
                        <ThemedIcon iconName={item.iconName} />
                        <TText style={{ flex: 1 }}>{item.label}</TText>
                        <ThemedIcon iconName="right" size={14} color={color.text._400} />
                    </ListButton>
                )}
            />
        </SafeAreaView>
    )
}

export default TestScreens
