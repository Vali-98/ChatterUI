import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { View } from 'react-native'
import Animated, {
    cancelAnimation,
    useAnimatedStyle,
    useSharedValue,
    withRepeat,
    withTiming,
} from 'react-native-reanimated'

import IconButton from '@components/buttons/IconButton'
import ThemedIcon from '@components/icons/ThemedIcon'
import { Theme } from '@lib/theme/ThemeManager'

import MediaCard, { type MediaCardProps } from './MediaCard'

type AudioCardProps = MediaCardProps & {
    playing?: boolean
    onPlay: () => void
}

const AudioCard = ({ playing = false, onPlay, ...props }: AudioCardProps) => {
    const { color } = Theme.useTheme()
    const { t } = useTranslation()
    const opacity = useSharedValue(1)
    useEffect(() => {
        opacity.set(playing ? withRepeat(withTiming(0.45, { duration: 650 }), -1, true) : 1)
        return () => cancelAnimation(opacity)
    }, [playing, opacity])
    const pulse = useAnimatedStyle(() => ({ opacity: opacity.value }))
    return (
        <MediaCard {...props}>
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8 }}>
                <ThemedIcon
                    iconName={{ family: 'material', name: 'music-note' }}
                    size={44}
                    color={color.text._400}
                />
                <Animated.View style={[pulse, { position: 'absolute', right: 2, bottom: 4 }]}>
                    <IconButton
                        iconName="play-circle"
                        iconSize={28}
                        level="primary"
                        disabled={playing}
                        accessibilityLabel={t('audio.play')}
                        onPress={(event) => {
                            event.stopPropagation()
                            onPlay()
                        }}
                    />
                </Animated.View>
            </View>
        </MediaCard>
    )
}

export default AudioCard
