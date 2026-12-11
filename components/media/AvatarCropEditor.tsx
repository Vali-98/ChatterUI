import { Image } from 'expo-image'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Modal, StyleSheet, View } from 'react-native'
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler'
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated'
import { SafeAreaView } from 'react-native-safe-area-context'

import TText from '@components/text/TText'
import BottomSheetControls, { BottomSheetButton } from '@components/views/BottomSheetControls'
import type { AvatarCrop } from '@db/schema'
import { Logger } from '@lib/state/Logger'
import { Theme } from '@lib/theme/ThemeManager'
import { clampCrop, DEFAULT_AVATAR_CROP, getAvatarBounds } from '@lib/utils/avatarCrop'

const AvatarCropEditor = ({
    uri,
    crop,
    onSave,
    onClose,
}: {
    uri: string
    crop: AvatarCrop | null
    onSave: (crop: AvatarCrop) => Promise<void>
    onClose: () => void
}) => {
    const { t } = useTranslation()
    const { color } = Theme.useTheme()
    const [viewport, setViewport] = useState({ width: 0, height: 0 })
    const size = Math.min(viewport.width, viewport.height) * 0.8
    const left = (viewport.width - size) / 2
    const top = (viewport.height - size) / 2
    const [loaded, setLoaded] = useState(false)
    const x = useSharedValue(crop?.x ?? DEFAULT_AVATAR_CROP.x)
    const y = useSharedValue(crop?.y ?? DEFAULT_AVATAR_CROP.y)
    const zoom = useSharedValue(crop?.zoom ?? DEFAULT_AVATAR_CROP.zoom)
    const imageWidth = useSharedValue(1)
    const imageHeight = useSharedValue(1)
    const startX = useSharedValue(0)
    const startY = useSharedValue(0)
    const startZoom = useSharedValue(1)
    const pan = Gesture.Pan()
        .maxPointers(1)
        .enabled(loaded)
        .onStart(() => {
            startX.value = x.value
            startY.value = y.value
        })
        .onUpdate((event) => {
            const bounds = getAvatarBounds(imageWidth.value, imageHeight.value, size, size, {
                x: x.value,
                y: y.value,
                zoom: zoom.value,
            })
            const overflowX = bounds.width - size
            const overflowY = bounds.height - size
            x.value =
                overflowX > 0 ? clampCrop(startX.value - event.translationX / overflowX, 0, 1) : 0.5
            y.value =
                overflowY > 0 ? clampCrop(startY.value - event.translationY / overflowY, 0, 1) : 0.5
        })
    const pinch = Gesture.Pinch()
        .enabled(loaded)
        .onStart(() => {
            startZoom.value = zoom.value
        })
        .onUpdate((event) => {
            zoom.value = clampCrop(startZoom.value * event.scale, 1, 5)
        })
    const imageStyle = useAnimatedStyle(() => {
        const bounds = getAvatarBounds(imageWidth.value, imageHeight.value, size, size, {
            x: x.value,
            y: y.value,
            zoom: zoom.value,
        })
        return { ...bounds, left: bounds.left + left, top: bounds.top + top }
    })
    const save = async () => {
        if (!loaded) return
        try {
            await onSave({ x: x.get(), y: y.get(), zoom: zoom.get() })
            onClose()
        } catch (error) {
            Logger.errorToast(t('common.imageCrop.saveFailed'), error)
        }
    }
    return (
        <Modal visible animationType="fade" onRequestClose={onClose}>
            <GestureHandlerRootView style={{ flex: 1, backgroundColor: color.neutral._100 }}>
                <SafeAreaView style={{ flex: 1 }}>
                    <View style={{ paddingHorizontal: 16, paddingVertical: 12, gap: 8 }}>
                        <TText size={20}>{t('common.imageCrop.adjust')}</TText>
                        <TText color="400">{t('common.imageCrop.instructions')}</TText>
                    </View>
                    <GestureDetector gesture={Gesture.Simultaneous(pan, pinch)}>
                        <View
                            style={{ flex: 1, overflow: 'hidden' }}
                            onLayout={({ nativeEvent: { layout } }) => setViewport(layout)}>
                            <Animated.View style={[{ position: 'absolute' }, imageStyle]}>
                                <Image
                                    source={{ uri }}
                                    contentFit="fill"
                                    cachePolicy="none"
                                    style={{ flex: 1 }}
                                    onLoad={({ source }) => {
                                        imageWidth.set(source.width)
                                        imageHeight.set(source.height)
                                        setLoaded(true)
                                    }}
                                />
                            </Animated.View>
                            <View pointerEvents="none" style={StyleSheet.absoluteFill}>
                                <View
                                    style={[
                                        styles.shade,
                                        {
                                            backgroundColor: color.neutral._100,
                                            top: 0,
                                            left: 0,
                                            right: 0,
                                            height: top,
                                        },
                                    ]}
                                />
                                <View
                                    style={[
                                        styles.shade,
                                        {
                                            backgroundColor: color.neutral._100,
                                            top: top + size,
                                            left: 0,
                                            right: 0,
                                            bottom: 0,
                                        },
                                    ]}
                                />
                                <View
                                    style={[
                                        styles.shade,
                                        {
                                            backgroundColor: color.neutral._100,
                                            top,
                                            left: 0,
                                            width: left,
                                            height: size,
                                        },
                                    ]}
                                />
                                <View
                                    style={[
                                        styles.shade,
                                        {
                                            backgroundColor: color.neutral._100,
                                            top,
                                            left: left + size,
                                            right: 0,
                                            height: size,
                                        },
                                    ]}
                                />
                                <View
                                    style={{
                                        position: 'absolute',
                                        top,
                                        left,
                                        width: size,
                                        height: size,
                                    }}>
                                    <View
                                        style={[
                                            styles.corner,
                                            {
                                                borderColor: color.primary._500,
                                                top: 0,
                                                left: 0,
                                                borderTopWidth: 3,
                                                borderLeftWidth: 3,
                                            },
                                        ]}
                                    />
                                    <View
                                        style={[
                                            styles.corner,
                                            {
                                                borderColor: color.primary._500,
                                                top: 0,
                                                right: 0,
                                                borderTopWidth: 3,
                                                borderRightWidth: 3,
                                            },
                                        ]}
                                    />
                                    <View
                                        style={[
                                            styles.corner,
                                            {
                                                borderColor: color.primary._500,
                                                bottom: 0,
                                                left: 0,
                                                borderBottomWidth: 3,
                                                borderLeftWidth: 3,
                                            },
                                        ]}
                                    />
                                    <View
                                        style={[
                                            styles.corner,
                                            {
                                                borderColor: color.primary._500,
                                                bottom: 0,
                                                right: 0,
                                                borderBottomWidth: 3,
                                                borderRightWidth: 3,
                                            },
                                        ]}
                                    />
                                </View>
                            </View>
                        </View>
                    </GestureDetector>
                    <View style={{ paddingHorizontal: 16, paddingVertical: 24 }}>
                        <BottomSheetControls>
                            <BottomSheetButton
                                label={t('common.actions.reset')}
                                level="muted"
                                variant="tertiary"
                                onPress={() => {
                                    x.set(DEFAULT_AVATAR_CROP.x)
                                    y.set(DEFAULT_AVATAR_CROP.y)
                                    zoom.set(DEFAULT_AVATAR_CROP.zoom)
                                }}
                            />
                            <BottomSheetButton
                                label={t('common.actions.cancel')}
                                variant="tertiary"
                                onPress={onClose}
                            />
                            <BottomSheetButton
                                label={t('common.actions.save')}
                                disabled={!loaded}
                                onPress={save}
                            />
                        </BottomSheetControls>
                    </View>
                </SafeAreaView>
            </GestureHandlerRootView>
        </Modal>
    )
}

export default AvatarCropEditor

const styles = StyleSheet.create({
    shade: { position: 'absolute', opacity: 0.65 },
    corner: { position: 'absolute', width: 24, height: 24 },
})
