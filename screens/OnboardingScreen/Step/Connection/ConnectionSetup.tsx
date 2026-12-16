import AntDesign from '@react-native-vector-icons/ant-design/static'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { View } from 'react-native'
import Animated, { FadeIn } from 'react-native-reanimated'

import ListButton from '@components/buttons/ListButton'
import ThemedButton from '@components/buttons/ThemedButton'
import Aicons, { AiconsGlyphName } from '@components/icons/Aicons'
import TText from '@components/text/TText'
import BottomSheet, { useBottomSheetRef } from '@components/views/BottomSheet'
import ListCard from '@components/views/ListCard'
import { APIConfiguration } from '@lib/engine/api/builder.types'
import { useConnectionStore } from '@lib/engine/api/connectionStore'
import { defaultTemplates } from '@lib/engine/api/prebuiltTemplates'
import { type ConnectionDraft, isConnectionReady } from '@lib/onboarding/connection'
import { Theme } from '@lib/theme/themeManager'

import ConnectionForm from './ConnectionForm'

// Template identifiers, matching the connection configuration names.
const PROVIDER_NAMES = ['OpenAI', 'Google AI Studio', 'Open Router', 'Claude']

const ConnectionSetup = ({
    value: confirmedValue,
    onChange: confirmValue,
}: {
    value?: ConnectionDraft
    onChange: (value: ConnectionDraft | undefined) => void
}) => {
    const { t } = useTranslation()
    const { color } = Theme.useTheme()
    const sheet = useBottomSheetRef()
    const [editing, setEditing] = useState<{ template: APIConfiguration; value: ConnectionDraft }>()
    const [showAll, setShowAll] = useState(false)
    const customTemplates = useConnectionStore((state) => state.customTemplates)
    const templates = useMemo(() => [...defaultTemplates, ...customTemplates], [customTemplates])
    const choose = (template: APIConfiguration) => {
        const value =
            confirmedValue?.configName === template.name
                ? confirmedValue
                : {
                      ...template.defaultValues,
                      configName: template.name,
                      friendlyName: template.name,
                      ...(template.name === 'Chat Completions' && {
                          endpoint: '',
                          modelEndpoint: '',
                          friendlyName: t('onboarding.selfHosted'),
                      }),
                  }
        setEditing({ template, value })
        sheet.current?.open()
    }
    const confirmedTemplate = templates.find((item) => item.name === confirmedValue?.configName)
    if (isConnectionReady(confirmedValue, confirmedTemplate) && confirmedValue) {
        return (
            <Animated.View entering={FadeIn.duration(250)} style={{ gap: 24 }}>
                <TText size={28} style={{ fontWeight: '600' }}>
                    {t('onboarding.connectionReady')}
                </TText>
                <ListCard active={false} style={{ padding: 16, alignItems: 'center', gap: 14 }}>
                    <Aicons
                        name={(confirmedTemplate?.ui.display?.icon ?? 'link') as AiconsGlyphName}
                        size={20}
                        color={color.text._400}
                    />
                    <TText size={16} style={{ flex: 1 }}>
                        {confirmedValue.friendlyName}
                    </TText>
                    <TText color="400">{t('onboarding.configured')}</TText>
                </ListCard>
                <TText color="400">{t('onboarding.connectionReadyHint')}</TText>
                <ThemedButton
                    variant="tertiary"
                    label={t('common.actions.reset')}
                    level="muted"
                    viewStyle={{ alignSelf: 'flex-start' }}
                    onPress={() => {
                        confirmValue(undefined)
                    }}
                />
            </Animated.View>
        )
    }
    return (
        <View style={{ gap: 16 }}>
            {[
                {
                    title: t('onboarding.providers'),
                    items: templates.filter((item) => PROVIDER_NAMES.includes(item.name)),
                },
                {
                    title: t('onboarding.selfHosted'),
                    items: templates.filter((item) => item.name === 'Chat Completions'),
                },
                ...(showAll
                    ? [
                          {
                              title: t('onboarding.otherApis'),
                              items: templates.filter(
                                  (item) =>
                                      !PROVIDER_NAMES.includes(item.name) &&
                                      item.name !== 'Chat Completions'
                              ),
                          },
                      ]
                    : []),
            ].map((group) => (
                <View key={group.title} style={{ gap: 10 }}>
                    <TText color="400">{group.title}</TText>
                    {group.items.map((item) => (
                        <ListButton
                            key={item.name}
                            active={confirmedValue?.configName === item.name}
                            onPress={() => choose(item)}
                            style={{ padding: 16, alignItems: 'center', gap: 14 }}>
                            <Aicons
                                name={(item.ui.display?.icon ?? 'link') as AiconsGlyphName}
                                size={30}
                                color={color.text._400}
                            />
                            <TText size={16} style={{ flex: 1 }}>
                                {item.ui.display?.name ?? item.name}
                            </TText>
                            {confirmedValue?.configName === item.name ? (
                                <TText color="400">{t('onboarding.configured')}</TText>
                            ) : (
                                <AntDesign name="right" size={18} color={color.text._400} />
                            )}
                        </ListButton>
                    ))}
                </View>
            ))}
            {!showAll && (
                <ThemedButton
                    iconName="down"
                    iconSize={16}
                    variant="secondary"
                    label={t('onboarding.showAll')}
                    onPress={() => setShowAll(!showAll)}
                />
            )}
            <BottomSheet
                ref={sheet}
                onClose={() => setEditing(undefined)}
                sheetStyle={{ maxHeight: '85%', flex: 1 }}
                bodyContainerStyle={[{ paddingHorizontal: 16, paddingVertical: 16 }, { flex: 1 }]}>
                {editing && (
                    <ConnectionForm
                        key={editing.template.name}
                        template={editing.template}
                        initialValue={editing.value}
                        onSave={(value) => {
                            confirmValue(value)
                            sheet.current?.close()
                        }}
                    />
                )}
            </BottomSheet>
            <TText color="400">{t('onboarding.connectionLater')}</TText>
        </View>
    )
}
export default ConnectionSetup
