import { Asset } from 'expo-asset'
import { useState } from 'react'
import { ScrollView, View } from 'react-native'

import ThemedButton from '@components/buttons/ThemedButton'
import AudioCard from '@components/media/AudioCard'
import ImageCard from '@components/media/ImageCard'
import TText from '@components/text/TText'

const aiBotImage = { uri: Asset.fromModule(require('../../assets/models/aibot.raw')).uri }

const samples = [
    {
        id: 1,
        type: 'image',
        name: 'AI Bot.png',
        source: aiBotImage,
    },
    { id: 2, type: 'audio', name: 'Voice recording.wav' },
    {
        id: 3,
        type: 'image',
        name: 'Another AI Bot image.png',
        source: aiBotImage,
    },
    { id: 4, type: 'audio', name: 'A longer audio filename to check wrapping.mp3' },
] as const

const MediaCardsTest = () => {
    const [removed, setRemoved] = useState<number[]>([])
    const [playing, setPlaying] = useState<number>()
    const [selected, setSelected] = useState('No image selected')
    const renderCard = (item: (typeof samples)[number]) => {
        const onRemove = () => {
            setRemoved((current) => [...current, item.id])
            if (playing === item.id) setPlaying(undefined)
        }
        return item.type === 'image' ? (
            <ImageCard
                key={item.id}
                name={item.name}
                source={item.source}
                onPress={() => setSelected(item.name)}
                onRemove={onRemove}
            />
        ) : (
            <AudioCard
                key={item.id}
                name={item.name}
                playing={playing === item.id}
                onPlay={() => setPlaying(item.id)}
                onRemove={onRemove}
            />
        )
    }
    const visible = samples.filter((item) => !removed.includes(item.id))
    return (
        <View style={{ gap: 12 }}>
            <TText color="400">Playback is simulated. Both layouts share the sample state.</TText>
            <TText>Horizontal input layout</TText>
            <ScrollView horizontal contentContainerStyle={{ gap: 8 }}>
                {visible.map(renderCard)}
            </ScrollView>
            <TText>Wrapping editor layout</TText>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {visible.map(renderCard)}
            </View>
            <TText color="400">{selected}</TText>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                <ThemedButton label="Stop playback" onPress={() => setPlaying(undefined)} />
                <ThemedButton
                    label="Reset samples"
                    onPress={() => {
                        setRemoved([])
                        setPlaying(undefined)
                        setSelected('No image selected')
                    }}
                />
            </View>
        </View>
    )
}

export default MediaCardsTest
