import { type StyleProp, View, type ViewStyle } from 'react-native'

import IconButton from '@components/buttons/IconButton'
import TText from '@components/text/TText'
import ContextMenu from '@components/views/ContextMenu'
import { Theme } from '@lib/theme/themeManager'

type SortControlProps<T extends string> = {
    options: readonly { value: T; label: string }[]
    value: T
    onChange: (value: T) => void
    direction: 'asc' | 'desc'
    onToggleDirection: () => void
    viewStyle?: StyleProp<ViewStyle>
}

const SortControl = <T extends string>({
    options,
    value,
    onChange,
    direction,
    onToggleDirection,
    viewStyle,
}: SortControlProps<T>) => {
    const { color } = Theme.useTheme()

    return (
        <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 8 }, viewStyle]}>
            <IconButton
                level="muted"
                iconName={{
                    family: 'octicons',
                    name: direction === 'asc' ? 'sort-asc' : 'sort-desc',
                }}
                onPress={onToggleDirection}
            />
            <ContextMenu placement="bottom">
                <ContextMenu.Trigger
                    style={{
                        paddingHorizontal: 8,
                        paddingVertical: 4,
                        borderWidth: 1,
                        borderColor: color.neutral._400,
                        borderRadius: 12,
                    }}>
                    <TText color="400">
                        {options.find((option) => option.value === value)?.label}
                    </TText>
                </ContextMenu.Trigger>
                <ContextMenu.Body>
                    {options.map((option) => (
                        <ContextMenu.Button
                            key={option.value}
                            label={option.label}
                            style={
                                option.value === value
                                    ? { backgroundColor: color.neutral._300 }
                                    : undefined
                            }
                            onPress={() => onChange(option.value)}
                        />
                    ))}
                </ContextMenu.Body>
            </ContextMenu>
        </View>
    )
}

export default SortControl
