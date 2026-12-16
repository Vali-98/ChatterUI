import { useEffect } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useShallow } from 'zustand/react/shallow'

import IconButton from '@components/buttons/IconButton'
import ThemedSwitch from '@components/input/ThemedSwitch'
import { useBottomSheetRef } from '@components/views/BottomSheet'
import ListCard, { ListCardSection } from '@components/views/ListCard'
import { Connection, useConnectionStore } from '@lib/engine/api/connectionStore'
import { Theme } from '@lib/theme/themeManager'

import ConnectionEditor from './ConnectionEditor'

type ConnectionItemProps = {
    item: Connection
    pendingOpen?: number
}

const ConnectionItem: React.FC<ConnectionItemProps> = ({ item, pendingOpen }) => {
    const { spacing } = Theme.useTheme()
    const styles = useStyles()
    const editorRef = useBottomSheetRef()
    const {
        activeConnectionId,
        setActiveConnection,
        template,
        showCustomFields,
        updateConnection,
        removeConnection,
        addConnection,
    } = useConnectionStore(
        useShallow((state) => ({
            template:
                state.getTemplates().find((template) => template.name === item.configName) ??
                state.getTemplates()[0],
            showCustomFields: state.preferences.showCustomFields,
            updateConnection: state.updateConnection,
            removeConnection: state.removeConnection,
            addConnection: state.addConnection,
            activeConnectionId: state.activeConnectionId,
            setActiveConnection: state.setActiveConnection,
        }))
    )

    useEffect(() => {
        if (item.id === pendingOpen) editorRef.current?.open()
    }, [editorRef, item.id, pendingOpen])

    const active = item.id === activeConnectionId

    return (
        <ListCard style={{ paddingLeft: spacing.l }} active={active}>
            <ConnectionEditor
                originalValues={item}
                template={template}
                ref={editorRef}
                showCustomFields={showCustomFields}
                onSave={(values) => updateConnection(item.id, values)}
                onDelete={() => removeConnection(item.id)}
                onClone={(values) => {
                    addConnection(values)
                }}
            />
            <ListCardSection style={{ columnGap: spacing.xl, paddingVertical: spacing.xl }}>
                <ThemedSwitch
                    value={active}
                    onChangeValue={(value) => {
                        setActiveConnection(value ? item.id : null)
                    }}
                />
                <View>
                    <Text numberOfLines={1} style={active ? styles.name : styles.nameInactive}>
                        {item.friendlyName}
                    </Text>
                    <Text style={active ? styles.config : styles.configInactive}>
                        {item.configName}
                    </Text>
                </View>
            </ListCardSection>
            <ListCardSection>
                <IconButton
                    onPress={() => editorRef.current?.open()}
                    variant="tertiary"
                    iconName="edit"
                    iconSize={24}
                    viewStyle={{ paddingHorizontal: spacing.l }}
                />
            </ListCardSection>
        </ListCard>
    )
}

export default ConnectionItem

const useStyles = () => {
    const { color, fontSize } = Theme.useTheme()
    return StyleSheet.create({
        name: {
            fontSize: fontSize.l,
            color: color.text._100,
        },

        nameInactive: {
            fontSize: fontSize.l,
            color: color.text._400,
        },

        config: {
            color: color.text._400,
        },

        configInactive: {
            color: color.text._700,
        },
    })
}
