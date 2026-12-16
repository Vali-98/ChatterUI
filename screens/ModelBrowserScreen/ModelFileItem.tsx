import { View, type ColorValue } from 'react-native'

import ListButton from '@components/buttons/ListButton'
import ThemedIcon from '@components/icons/ThemedIcon'
import TText from '@components/text/TText'
import { fileQuant, isModelTooLarge, isPreferredFile } from '@lib/downloads/browser'
import type { BrowserFile } from '@lib/downloads/huggingFace'
import { fileSidecar } from '@lib/state/models/ggml'
import { Theme } from '@lib/theme/themeManager'
import { readableFileSize } from '@lib/utils/file'

const FileBadge = ({
    label,
    color,
    borderColor = color,
}: {
    label: string
    color: ColorValue
    borderColor?: ColorValue
}) => (
    <TText
        size={12}
        style={{
            color,
            borderColor,
            borderRadius: 999,
            borderWidth: 1,
            paddingHorizontal: 8,
            paddingVertical: 3,
        }}>
        {label}
    </TText>
)

const ModelFileItem = ({
    item,
    selected,
    onPress,
    dotprod,
    memory,
}: {
    item: BrowserFile
    selected: boolean
    onPress: () => void
    dotprod: boolean
    memory: number
}) => {
    const { color } = Theme.useTheme()
    const sidecar = fileSidecar(item.name)
    const quant = fileQuant(item.name)
    const quantColor = dotprod && isPreferredFile(item) ? color.primary._500 : color.text._400
    const sizeColor = !memory
        ? color.text._400
        : isModelTooLarge(item.sizeBytes, memory)
          ? color.error._500
          : item.sizeBytes <= memory * 0.4
            ? color.primary._500
            : color.warning._500
    return (
        <ListButton
            active={selected}
            onPress={onPress}
            style={{ paddingHorizontal: 12, paddingVertical: 14, alignItems: 'center', gap: 12 }}>
            <View style={{ flex: 1, gap: 6 }}>
                <TText>{item.name}</TText>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                    {sidecar && (
                        <FileBadge
                            label={sidecar.toUpperCase()}
                            color={color.text._400}
                            borderColor={color.neutral._400}
                        />
                    )}
                    {quant && (
                        <FileBadge
                            label={quant}
                            color={quantColor}
                            borderColor={
                                dotprod && isPreferredFile(item)
                                    ? color.primary._500
                                    : color.neutral._400
                            }
                        />
                    )}
                    <FileBadge label={readableFileSize(item.sizeBytes)} color={sizeColor} />
                </View>
            </View>
            {selected && <ThemedIcon iconName="check" size={18} />}
        </ListButton>
    )
}
export default ModelFileItem
