import { useTranslation } from 'react-i18next'
import { StyleSheet, Text, View } from 'react-native'
import { useShallow } from 'zustand/react/shallow'

import Alert from '@components/views/Alert'
import Avatar from '@components/views/Avatar'
import ContextMenu from '@components/views/ContextMenu'
import Drawer from '@components/views/Drawer'
import { Characters } from '@lib/state/characters'
import { CharacterLinks } from '@lib/state/characters/links'
import { Theme } from '@lib/theme/ThemeManager'
import { getFriendlyTimeStamp } from '@lib/utils/Time'

type UserCardListItem = Awaited<ReturnType<typeof Characters.db.live.cardList>>[0]

type UserListingProps = {
    user: UserCardListItem
}

const UserListing: React.FC<UserListingProps> = ({ user }) => {
    const { t } = useTranslation()
    const styles = useStyles()
    const setShow = Drawer.useDrawerStore((state) => state.setShow)

    const setShowDrawer = (isOpen: boolean) => {
        setShow(Drawer.ID.USERLIST, isOpen)
    }

    const { userId, setCard } = Characters.useUserStore(
        useShallow((state) => ({
            userId: state.id,
            setCard: state.setCard,
        }))
    )

    const handleDeleteCard = async (close: () => void) => {
        close()
        Alert.alert({
            title: t('users.edit.card.delete'),
            description: t('users.edit.card.deletedesc', { name: user.name }),
            buttons: [
                { label: t('common.actions.cancel') },
                {
                    label: t('users.edit.card.delete'),
                    onPress: async () => {
                        await Characters.actions.deleteCard(user.id)
                        await Characters.db.query.cardList({ type: 'user' }).then(async (list) => {
                            if (list.length === 0) {
                                // eslint-disable-next-line i18next/no-literal-string
                                const defaultName = 'User'
                                const id = await Characters.db.create.blankCard(defaultName, {
                                    type: 'user',
                                })
                                setCard(id)
                                return
                            }
                            if (userId && list.some((item) => item.id === userId)) return
                            setCard(list[0].id)
                        })
                        await CharacterLinks.db.delete.linksByTarget({
                            type: 'user_id',
                            value: user.id,
                        })
                    },
                    type: 'warning',
                },
            ],
        })
    }

    const handleDuplicateCard = (close: () => void) => {
        Alert.alert({
            title: t('users.edit.card.clone'),
            description: t('users.edit.card.clonedesc', { name: user.name }),
            buttons: [
                { label: t('common.actions.cancel') },
                {
                    label: t('users.edit.card.clone'),
                    onPress: async () => {
                        close()
                        await Characters.actions.duplicateCard(user.id)
                    },
                },
            ],
        })
    }

    return (
        <ContextMenu placement="center">
            <ContextMenu.Trigger
                longPress
                onPress={() => {
                    setCard(user.id)
                    setShowDrawer(false)
                }}>
                <View
                    style={
                        user.id === userId
                            ? styles.longButtonSelectedContainer
                            : styles.longButtonContainer
                    }>
                    <View style={styles.longButton}>
                        <View
                            style={{
                                flexDirection: 'row',
                                flex: 1,
                            }}>
                            <Avatar
                                crop={user.avatar_crop}
                                targetImage={Characters.getCardImageUri(user.image_id)}
                                style={styles.avatar}
                            />
                            <View style={{ flex: 1, paddingLeft: 12 }}>
                                <View
                                    style={{
                                        flexDirection: 'row',
                                        justifyContent: 'space-between',
                                    }}>
                                    <Text style={styles.nametag}>{user.name}</Text>
                                    <Text style={styles.timestamp}>
                                        {user.last_modified &&
                                            getFriendlyTimeStamp(user.last_modified)}
                                    </Text>
                                </View>
                            </View>
                        </View>
                    </View>
                </View>
            </ContextMenu.Trigger>
            <ContextMenu.Body>
                <ContextMenu.Button
                    label={t('common.actions.clone')}
                    icon="copy"
                    closeOnPress={false}
                    onPress={handleDuplicateCard}
                />
                <ContextMenu.Button
                    label={t('common.actions.delete')}
                    icon="delete"
                    variant="warning"
                    closeOnPress={false}
                    onPress={handleDeleteCard}
                />
            </ContextMenu.Body>
        </ContextMenu>
    )
}

export default UserListing

const useStyles = () => {
    const { color, spacing, borderWidth, borderRadius, fontSize } = Theme.useTheme()

    return StyleSheet.create({
        longButton: {
            flexDirection: 'row',
            alignItems: 'center',
            flex: 1,
            padding: spacing.l,
        },

        longButtonContainer: {
            borderColor: color.neutral._100,
            borderWidth: borderWidth.m,
            flexDirection: 'row',
            marginBottom: spacing.m,
            justifyContent: 'space-between',
            alignItems: 'center',
            borderRadius: spacing.m,
            flex: 1,
        },

        longButtonSelectedContainer: {
            borderColor: color.primary._500,
            borderWidth: borderWidth.m,
            flexDirection: 'row',
            marginBottom: spacing.m,
            justifyContent: 'space-between',
            alignItems: 'center',
            borderRadius: spacing.m,
            flex: 1,
        },

        avatar: {
            width: 48,
            height: 48,
            borderRadius: borderRadius.l,
            backgroundColor: color.neutral._100,
            borderWidth: borderWidth.s,
            borderColor: color.primary._300,
        },

        nametag: {
            fontSize: fontSize.l,
            fontWeight: '500',
            color: color.text._200,
        },

        timestamp: {
            fontSize: fontSize.s,
            color: color.text._400,
        },
    })
}
