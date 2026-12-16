import { Asset } from 'expo-asset'
import { useIsFocused, useRouter } from 'expo-router'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import AvatarCropEditor from '@components/media/AvatarCropEditor'
import ImageGallery from '@components/media/ImageGallery'
import BottomSheetControls, { BottomSheetButton } from '@components/views/BottomSheetControls'
import { type CharacterCard, Characters } from '@lib/state/characters'
import { useAvatarViewerStore } from '@lib/state/components/avatarViewer'
import { FileOperations } from '@lib/utils/file'

const AvatarViewer = ({ editorButton = true }: { editorButton?: boolean }) => {
    const focused = useIsFocused()
    const show = useAvatarViewerStore((state) => state.showViewer)
    const isUser = useAvatarViewerStore((state) => state.isUser)
    const character = Characters.useCharacterState((state) =>
        show && focused && !isUser ? state.card : undefined
    )
    const user = Characters.useUserStore((state) =>
        show && focused && isUser ? state.card : undefined
    )
    const card = isUser ? user : character
    if (!show || !card) return null
    return (
        <AvatarGallery
            key={`${card.id}-${card.image_id}`}
            card={card}
            editorButton={editorButton}
        />
    )
}

const AvatarGallery = ({ card, editorButton }: { card: CharacterCard; editorButton: boolean }) => {
    const { t } = useTranslation()
    const router = useRouter()
    const [editing, setEditing] = useState(false)
    const imageUri = Characters.getCardImageUri(card.image_id)
    const hasImage = FileOperations.fileExists(imageUri)
    const uri = hasImage ? imageUri : Asset.fromModule(require('@assets/user.png')).uri
    const close = () => useAvatarViewerStore.getState().setShow(false)
    return (
        <ImageGallery
            images={[{ uri, name: card.name }]}
            initialIndex={0}
            onClose={close}
            showTokenEstimate={false}
            actions={
                <>
                    <BottomSheetControls>
                        <BottomSheetButton
                            label={t('common.imageCrop.adjust')}
                            iconName="scan"
                            disabled={!hasImage}
                            onPress={() => setEditing(true)}
                        />
                        {editorButton && (
                            <BottomSheetButton
                                label={t('common.actions.edit')}
                                iconName="edit"
                                onPress={() => {
                                    close()
                                    router.push(
                                        card.type === 'user' ? '/users' : '/characterEditor'
                                    )
                                }}
                            />
                        )}
                    </BottomSheetControls>
                    {editing && (
                        <AvatarCropEditor
                            uri={uri}
                            crop={card.avatar_crop}
                            onSave={async (crop) => {
                                await Characters.db.update.cardFields(card.id, {
                                    avatar_crop: crop,
                                })
                            }}
                            onClose={() => setEditing(false)}
                        />
                    )}
                </>
            }
        />
    )
}

export default AvatarViewer
