import { Image, ImageProps } from 'expo-image'
import { useState } from 'react'
import { StyleSheet, View } from 'react-native'

import type { AvatarCrop } from '@db/schema'
import { getAvatarBounds } from '@lib/utils/avatarCrop'

interface AvatarProps extends Omit<ImageProps, 'source' | 'onError'> {
    targetImage: string
    crop?: AvatarCrop | null
}

const CroppedAvatar = ({
    targetImage,
    crop,
    style,
    onLoad,
    onLayout,
    ...rest
}: AvatarProps & {
    crop: AvatarCrop
}) => {
    const [imageSize, setImageSize] = useState({ width: 0, height: 0 })
    const [frame, setFrame] = useState({ width: 0, height: 0 })
    const bounds =
        imageSize.width && imageSize.height && frame.width && frame.height
            ? getAvatarBounds(imageSize.width, imageSize.height, frame.width, frame.height, crop)
            : StyleSheet.absoluteFill
    return (
        <View style={[style, { overflow: 'hidden' }]} onLayout={onLayout}>
            <View style={{ flex: 1 }} onLayout={({ nativeEvent }) => setFrame(nativeEvent.layout)}>
                <Image
                    {...rest}
                    source={{ uri: targetImage }}
                    style={[{ position: 'absolute' }, bounds]}
                    contentFit="fill"
                    cachePolicy="none"
                    onLoad={(event) => {
                        setImageSize(event.source)
                        onLoad?.(event)
                    }}
                />
            </View>
        </View>
    )
}

const Avatar = ({ targetImage, crop, ...rest }: AvatarProps) => {
    if (crop)
        return <CroppedAvatar key={targetImage} {...rest} targetImage={targetImage} crop={crop} />
    return (
        <Image
            {...rest}
            source={{ uri: targetImage }}
            placeholder={require('@assets/user.png')}
            cachePolicy="none"
            placeholderContentFit="contain"
        />
    )
}

export default Avatar
