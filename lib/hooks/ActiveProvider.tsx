import { useMMKVBoolean } from 'react-native-mmkv'

import { AppSettings } from '@lib/constants/appSettings'
import { useActiveConnectionTemplate } from '@lib/engine/api/connectionStore'
import { useLocalRuntime } from '@lib/engine/local/runtime'
import { useAppMode } from '@lib/state/appMode'

export const useActiveProvider = () => {
    const { appMode } = useAppMode()
    const model = useLocalRuntime((state) => state.session?.model)
    const { apiValue } = useActiveConnectionTemplate()
    const [autoLoad] = useMMKVBoolean(AppSettings.AutoLoadLocal)

    if (appMode === 'local') return { mode: 'local', available: !!model || autoLoad }
    return { mode: 'remote', available: !!apiValue }
}
