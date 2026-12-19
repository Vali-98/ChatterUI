import { useMMKVBoolean } from 'react-native-mmkv'

import { AppSettings } from '@lib/constants/appSettings'
import { useActiveConnectionTemplate } from '@lib/engine/api/connectionStore'
import { useAppMode } from '@lib/state/appMode'

export const useCompletionMode = () => {
    const { appMode } = useAppMode()
    const { apiConfig } = useActiveConnectionTemplate()
    const [localTemplate] = useMMKVBoolean(AppSettings.UseModelTemplate)

    // local mode: return based on template usage
    if (appMode === 'local') return localTemplate ? 'chatCompletions' : 'textCompletions'

    // remote mode: return based on config type
    const completionType = apiConfig?.request.completionType.type
    if (completionType) return completionType

    // default if all else fails
    return 'textCompletions'
}
