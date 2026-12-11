import { launchImageLibraryAsync } from 'expo-image-picker'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ScrollView, Pressable, View } from 'react-native'
import { KeyboardAvoidingView } from 'react-native-keyboard-controller'
import Animated, { FadeInUp, FadeIn, LinearTransition } from 'react-native-reanimated'

import ThemedButton from '@components/buttons/ThemedButton'
import ThemedTextInput from '@components/input/ThemedTextInput'
import TText from '@components/text/TText'
import Avatar from '@components/views/Avatar'
import { useOnboardingStore } from '@lib/onboarding/store'
import { Characters } from '@lib/state/characters'
import { Theme } from '@lib/theme/ThemeManager'

const PersonaSetup = () => {
    const { name, description, avatar, setName, setDescription, setAvatar } = useOnboardingStore()
    const userImage = Characters.useUserStore((state) => state.getImageUri)
    const crop = Characters.useUserStore((state) => state.card?.avatar_crop)
    const imageUri = avatar ?? userImage()
    const { t } = useTranslation()
    const { color } = Theme.useTheme()
    const [descriptionVisible, setDescriptionVisible] = useState(!!description)
    const chooseAvatar = async () => {
        const result = await launchImageLibraryAsync({
            mediaTypes: ['images'],
            allowsEditing: true,
            aspect: [1, 1],
        })
        if (!result.canceled) setAvatar(result.assets[0].uri)
    }
    return (
        <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
            <ScrollView
                style={{ flex: 1 }}
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={{
                    flexGrow: 1,
                    paddingHorizontal: 24,
                    paddingTop: 36,
                    paddingBottom: 24,
                    justifyContent: 'center',
                }}>
                <Animated.View
                    entering={FadeInUp.duration(250)}
                    style={{
                        gap: 24,
                        width: '100%',
                        maxWidth: 520,
                        alignSelf: 'center',
                    }}>
                    <>
                        <TText size={28} style={{ fontWeight: '600', textAlign: 'center' }}>
                            {t('onboarding.persona')}
                        </TText>
                        <View style={{ gap: 24 }}>
                            <TText color="400" style={{ textAlign: 'center' }}>
                                {t('onboarding.personaDescription')}
                            </TText>
                            <Pressable
                                onPress={chooseAvatar}
                                accessibilityRole="button"
                                accessibilityLabel={t('onboarding.chooseAvatar')}
                                style={{ alignSelf: 'center', padding: 8 }}>
                                <Avatar
                                    crop={avatar ? null : crop}
                                    targetImage={imageUri}
                                    style={{
                                        width: 96,
                                        height: 96,
                                        borderRadius: 48,
                                        borderWidth: 2,
                                        borderColor: color.primary._500,
                                    }}
                                />
                            </Pressable>
                            <ThemedTextInput
                                viewStyle={{ width: '70%', maxWidth: 280, alignSelf: 'center' }}
                                label={t('common.labels.name')}
                                placeholder={t('onboarding.namePlaceholder')}
                                value={name}
                                onChangeText={setName}
                            />
                            <Animated.View layout={LinearTransition}>
                                {descriptionVisible ? (
                                    <Animated.View entering={FadeIn}>
                                        <ThemedTextInput
                                            label={t('onboarding.description')}
                                            placeholder={t('onboarding.descriptionPlaceholder')}
                                            value={description}
                                            onChangeText={setDescription}
                                            numberOfLines={4}
                                            multiline
                                        />
                                    </Animated.View>
                                ) : (
                                    <ThemedButton
                                        variant="secondary"
                                        iconName="plus"
                                        label={t('onboarding.addDescription')}
                                        onPress={() => setDescriptionVisible(true)}
                                        viewStyle={{ alignSelf: 'center' }}
                                    />
                                )}
                            </Animated.View>
                            <TText color="400" style={{ textAlign: 'center' }}>
                                {t('onboarding.personaLater')}
                            </TText>
                        </View>
                    </>
                </Animated.View>
            </ScrollView>
        </KeyboardAvoidingView>
    )
}
export default PersonaSetup
