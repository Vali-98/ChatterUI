import { useTranslation } from 'react-i18next'
import { View } from 'react-native'
import * as Progress from 'react-native-progress'
import { useShallow } from 'zustand/react/shallow'

import IconButton from '@components/buttons/IconButton'
import TText from '@components/text/TText'
import ListCard from '@components/views/ListCard'
import { useLocalModelResourceState } from '@lib/engine/generation/localResource'
import { Llama } from '@lib/engine/Local/LlamaLocal'
import { Logger } from '@lib/state/Logger'
import { Theme } from '@lib/theme/ThemeManager'

const CurrentModelCard = ({ importing }: { importing: boolean }) => {
    const { t } = useTranslation()
    const { color } = Theme.useTheme()
    const { model, unload } = Llama.useLlamaModelStore(
        useShallow((state) => ({ model: state.model, unload: state.unload }))
    )
    const { activity, operations, dismiss } = useLocalModelResourceState(
        useShallow((state) => ({
            activity: state.activity,
            operations: state.operations,
            dismiss: state.dismissNotice,
        }))
    )
    if (!model && !activity) return null
    const busy = operations > 0
    const name =
        activity?.kind === 'loading' && busy ? activity.name : (model?.name ?? activity?.name)
    return (
        <ListCard
            active={!!model}
            style={{
                flexDirection: 'column',
                paddingHorizontal: 24,
                paddingVertical: 16,
                gap: 12,
            }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <TText size={16} style={{ flex: 1 }}>
                    {name}
                </TText>
                {model ? (
                    <IconButton
                        iconName="close-circle"
                        iconSize={24}
                        level="error"
                        accessibilityLabel={t('model.unload')}
                        disabled={busy || importing}
                        onPress={async () => {
                            try {
                                await unload()
                            } catch (error) {
                                Logger.error(error)
                            }
                        }}
                    />
                ) : activity?.error !== undefined ? (
                    <IconButton
                        iconName="close"
                        accessibilityLabel={t('common.actions.close')}
                        onPress={dismiss}
                    />
                ) : null}
            </View>
            {busy && (
                <Progress.Bar
                    progress={Math.max(0, Math.min(100, activity?.progress ?? 0)) / 100}
                    indeterminate={activity?.progress === undefined}
                    width={null}
                    height={8}
                    borderWidth={0}
                    color={color.primary._500}
                    unfilledColor={color.neutral._300}
                />
            )}
            {activity?.error !== undefined && (
                <TText style={{ color: color.error._400 }}>{activity.error}</TText>
            )}
        </ListCard>
    )
}
export default CurrentModelCard
