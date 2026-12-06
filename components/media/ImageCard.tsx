import { Image, type ImageProps } from 'expo-image'
import { Pressable } from 'react-native'

import MediaCard, { type MediaCardProps } from './MediaCard'

type ImageCardProps = MediaCardProps & {
    source: ImageProps['source']
    onPress?: () => void
}

const ImageCard = ({ source, onPress, ...props }: ImageCardProps) => (
    <MediaCard {...props}>
        <Pressable
            style={{ flex: 1 }}
            onPress={(event) => {
                event.stopPropagation()
                onPress?.()
            }}
            disabled={!onPress}
            accessibilityLabel={props.name}>
            <Image
                source={source}
                contentFit="cover"
                cachePolicy="none"
                style={{ width: '100%', height: '100%' }}
            />
        </Pressable>
    </MediaCard>
)

export default ImageCard
