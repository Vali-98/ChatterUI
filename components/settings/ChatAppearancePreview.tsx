import AntDesign from '@react-native-vector-icons/ant-design/static'
import MaterialIcons from '@react-native-vector-icons/material-icons/static'
import Markdown, { type MarkdownStyles } from '@vali98/react-native-markdown-display'
import { Asset } from 'expo-asset'
import { Image, ImageBackground } from 'expo-image'
import { useTranslation } from 'react-i18next'
import { Text, View, type TextStyle } from 'react-native'
import Animated, { Easing, LinearTransition } from 'react-native-reanimated'

import { ChatStyle } from '@lib/state/ChatStyle'
import { getContrastingColor, getShadowColor } from '@lib/theme/contrast'
import type { ThemeColor } from '@lib/theme/ThemeColor'

const transition = LinearTransition.duration(250).easing(Easing.out(Easing.cubic))

const userAvatar = Asset.fromModule(require('@assets/user.png')).uri
const characterAvatar = Asset.fromModule(require('@assets/models/aibot.raw')).uri
const previewTime = new Date(2025, 0, 1, 10, 24).toLocaleTimeString()

type ChatAppearancePreviewProps = {
    color: ThemeColor
    fontSize?: ChatStyle.FontSize
    textWeight?: ChatStyle.TextWeight
    wide?: boolean
    alternate?: boolean
    backgroundUri?: string
}

const ChatAppearancePreview = ({
    color,
    fontSize = 'm',
    textWeight = 'normal',
    wide = false,
    alternate = false,
    backgroundUri,
}: ChatAppearancePreviewProps) => {
    const { t } = useTranslation()
    const weight = (base: number) =>
        `${Math.max(200, Math.min(900, base + ChatStyle.weightModifierMap[textWeight]))}` as TextStyle['fontWeight']
    const markdownStyle: MarkdownStyles = {
        body: { color: color.chat.text, gap: 0 },
        paragraph: {
            color: color.chat.text,
            fontSize: Math.max(ChatStyle.MIN_FONT_SIZE, 14 + ChatStyle.sizeModifierMap[fontSize]),
            fontWeight: weight(400),
            marginVertical: 4,
        },
        strong: { fontWeight: weight(700) },
        em: { color: color.chat.markdown.emphasis, fontStyle: 'italic' },
        double_quote: { color: color.chat.markdown.quote },
    }
    const messages = [
        {
            name: t('settings.appearance.previewUser'),
            content: t('settings.appearance.previewQuestion'),
            avatar: userAvatar,
            isUser: true,
        },
        {
            name: t('settings.appearance.previewCharacter'),
            content: t('settings.appearance.previewAnswer'),
            avatar: characterAvatar,
            isUser: false,
        },
    ]
    return (
        <Animated.View
            layout={transition}
            style={{ padding: 8, borderRadius: 16, backgroundColor: color.neutral._100, gap: 8 }}>
            <Text style={{ color: color.text._400, fontSize: 14 }}>
                {t('settings.appearance.preview')} · {color.name}
            </Text>
            <ImageBackground
                source={backgroundUri ? { uri: backgroundUri } : undefined}
                cachePolicy="none"
                style={{
                    backgroundColor: color.neutral._100,
                    borderRadius: 16,
                    overflow: 'hidden',
                    borderWidth: 1,
                    borderColor: color.neutral._300,
                }}>
                <Animated.View
                    layout={transition}
                    pointerEvents="none"
                    style={{ padding: 8, gap: 12 }}>
                    {messages.map((message, index) => {
                        const reversed = message.isUser && alternate
                        const inset = 64
                        const bubble = message.isUser ? color.chat.user : color.chat.character
                        return (
                            <Animated.View
                                key={index}
                                layout={transition}
                                style={{
                                    padding: wide ? 8 : 0,
                                    marginHorizontal: wide ? 0 : 8,
                                    borderRadius: 16,
                                    backgroundColor: wide
                                        ? color.neutral._100 + 'bb'
                                        : 'transparent',
                                    gap: wide ? 12 : 8,
                                }}>
                                <Animated.View
                                    layout={transition}
                                    style={{
                                        position: 'absolute',
                                        top: wide ? 8 : 0,
                                        left: reversed ? undefined : wide ? 8 : 0,
                                        right: reversed ? (wide ? 8 : 0) : undefined,
                                        alignItems: 'center',
                                        gap: 8,
                                    }}>
                                    <Image
                                        source={{ uri: message.avatar }}
                                        style={{ width: 48, height: 48, borderRadius: 16 }}
                                    />
                                    <Animated.Text
                                        layout={transition}
                                        style={{
                                            color: color.chat.metadata,
                                            height: wide ? 0 : 18,
                                            opacity: wide ? 0 : 1,
                                        }}>
                                        {t('chat.frame.entryNumber', { index: index + 1 })}
                                    </Animated.Text>
                                </Animated.View>
                                <Animated.View
                                    layout={transition}
                                    style={{
                                        minHeight: 48,
                                        marginLeft: reversed ? 0 : inset,
                                        marginRight: reversed ? inset : 0,
                                        justifyContent: 'center',
                                        alignItems: reversed ? 'flex-end' : 'flex-start',
                                        gap: 4,
                                    }}>
                                    <Animated.Text
                                        layout={transition}
                                        style={{ color: color.text._100, fontSize: 16 }}>
                                        {message.name}
                                    </Animated.Text>
                                    <Animated.Text
                                        layout={transition}
                                        style={{ color: color.chat.metadata, fontSize: 12 }}>
                                        {previewTime}
                                    </Animated.Text>
                                </Animated.View>
                                <Animated.View
                                    layout={transition}
                                    style={{
                                        marginLeft: !wide && !reversed ? inset : 0,
                                        marginRight: !wide && reversed ? inset : 0,
                                        backgroundColor: bubble.background,
                                        borderColor: bubble.border,
                                        borderWidth: 1,
                                        borderRadius: 8,
                                        paddingHorizontal: 8,
                                        paddingVertical: 4,
                                        boxShadow: [
                                            {
                                                offsetX: 1,
                                                offsetY: 1,
                                                spreadDistance: 2,
                                                blurRadius: 4,
                                                color: getShadowColor(color.shadow),
                                            },
                                        ],
                                    }}>
                                    <Markdown animate={false} style={markdownStyle}>
                                        {message.content}
                                    </Markdown>
                                </Animated.View>
                            </Animated.View>
                        )
                    })}
                    <Animated.View
                        layout={transition}
                        style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 8,
                            padding: 4,
                            backgroundColor: color.neutral._100 + 'cc',
                            borderWidth: 1,
                            borderColor: color.neutral._200,
                            borderRadius: 16,
                        }}>
                        <AntDesign name="caret-up" size={24} color={color.text._400} />
                        <AntDesign
                            name="paper-clip"
                            size={20}
                            color={color.text._400}
                            style={{
                                padding: 6,
                                backgroundColor: color.neutral._200,
                                borderRadius: 16,
                            }}
                        />
                        <View
                            style={{
                                flex: 1,
                                borderWidth: 2,
                                borderColor: color.primary._300,
                                backgroundColor: color.neutral._100,
                                borderRadius: 12,
                                padding: 8,
                            }}>
                            <Text style={{ color: color.text._700, fontSize: 14 }}>
                                {t('settings.appearance.previewInput')}
                            </Text>
                        </View>
                        <View
                            style={{
                                padding: 2,
                                borderWidth: 2,
                                borderColor: color.primary._500,
                                backgroundColor: color.primary._500,
                                borderRadius: 8,
                            }}>
                            <MaterialIcons
                                name="send"
                                size={24}
                                color={getContrastingColor(color.primary._500)}
                            />
                        </View>
                    </Animated.View>
                </Animated.View>
            </ImageBackground>
        </Animated.View>
    )
}

export default ChatAppearancePreview
