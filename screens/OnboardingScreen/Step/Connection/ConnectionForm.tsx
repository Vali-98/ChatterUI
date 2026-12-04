import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ScrollView, View } from 'react-native'

import ThemedButton from '@components/buttons/ThemedButton'
import DropdownSheet from '@components/input/DropdownSheet'
import ThemedTextInput from '@components/input/ThemedTextInput'
import TText from '@components/text/TText'
import { CLAUDE_VERSION } from '@lib/constants/generation'
import type { APIConfiguration } from '@lib/engine/API/APIBuilder.types'
import {
    getModelEndpoint,
    isConnectionReady,
    requiresConnectionKey,
    type ConnectionDraft,
} from '@lib/onboarding/connection'
import { getNestedValue } from '@lib/utils/Parsing'

const ConnectionForm = ({
    template,
    initialValue,
    onSave,
}: {
    template: APIConfiguration
    initialValue: ConnectionDraft
    onSave: (value: ConnectionDraft) => void
}) => {
    const { t } = useTranslation()
    const [value, setValue] = useState(initialValue)
    const patch = (changes: Partial<ConnectionDraft>) =>
        setValue((previous) => ({ ...previous, ...changes }))
    const { models, status, retry } = useConnectionModels(template, value.modelEndpoint, value.key)
    return (
        <>
            <ScrollView
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={{ gap: 16, paddingBottom: 24 }}>
                <TText size={22}>{template.ui.display?.name ?? template.name}</TText>
                {template.name === 'Chat Completions' && (
                    <TText color="400">{t('onboarding.selfHostedDescription')}</TText>
                )}
                <View style={{ gap: 12 }}>
                    <ThemedTextInput
                        label={t('connections.editor.friendlyName')}
                        value={value.friendlyName}
                        onChangeText={(friendlyName) => patch({ friendlyName })}
                    />
                    {template.ui.editableCompletionPath && (
                        <ThemedTextInput
                            label={t('connections.editor.completionUrl')}
                            value={value.endpoint}
                            placeholder={
                                template.name === 'Chat Completions'
                                    ? 'http://192.168.1.100:8080/v1/chat/completions'
                                    : undefined
                            }
                            onChangeText={(endpoint) =>
                                patch({
                                    endpoint,
                                    modelEndpoint: getModelEndpoint(value, endpoint),
                                })
                            }
                            autoCapitalize="none"
                            autoCorrect={false}
                        />
                    )}
                    {template.features.useKey && (
                        <ThemedTextInput
                            label={t('connections.editor.apiKey')}
                            value={value.key}
                            onChangeText={(key) => patch({ key })}
                            secureTextEntry
                            autoCapitalize="none"
                            autoCorrect={false}
                        />
                    )}
                    {template.ui.editableModelPath && (
                        <ThemedTextInput
                            label={t('connections.editor.modelUrl')}
                            value={value.modelEndpoint}
                            onChangeText={(modelEndpoint) => patch({ modelEndpoint })}
                            autoCapitalize="none"
                            autoCorrect={false}
                        />
                    )}
                    {template.features.useModel && (
                        <>
                            <DropdownSheet
                                keyExtractor={(item) =>
                                    String(getNestedValue(item, template.model.nameParser))
                                }
                                data={models}
                                selected={
                                    template.features.multipleModels
                                        ? value.model?.[0]
                                        : value.model
                                }
                                labelExtractor={(item) =>
                                    String(getNestedValue(item, template.model.nameParser) ?? '')
                                }
                                onChangeValue={(model) =>
                                    patch({
                                        model: template.features.multipleModels ? [model] : model,
                                    })
                                }
                                search
                                placeholder={t('connections.editor.selectModel')}
                            />
                            <TText color="400">{t(`onboarding.models.${status}`)}</TText>
                            {status === 'failed' && (
                                <ThemedButton
                                    variant="tertiary"
                                    label={t('common.actions.tryAgain')}
                                    onPress={retry}
                                />
                            )}
                        </>
                    )}
                </View>
            </ScrollView>

            <ThemedButton
                variant="secondary"
                label={t('common.actions.save')}
                disabled={!isConnectionReady(value, template)}
                onPress={() => onSave(value)}
            />
        </>
    )
}

type ModelRequest = { template: APIConfiguration; endpoint: string; key: string; attempt: number }
const useConnectionModels = (template: APIConfiguration, endpoint: string, key: string) => {
    const [attempt, setAttempt] = useState(0)
    const request = useMemo(
        () => ({ template, endpoint, key, attempt }),
        [template, endpoint, key, attempt]
    )
    const [result, setResult] = useState<{
        request: ModelRequest
        models: unknown[]
        status: 'ready' | 'failed'
    }>()
    const enabled =
        template.features.useModel &&
        !!endpoint.trim() &&
        (!requiresConnectionKey(template) || !!key.trim())
    useEffect(() => {
        if (!enabled) return
        const controller = new AbortController()
        const timer = setTimeout(async () => {
            const headers: Record<string, string> = {}
            if (template.features.useKey && key)
                headers[template.request.authHeader] = template.request.authPrefix + key
            if (template.name === 'Claude') headers['anthropic-version'] = CLAUDE_VERSION
            try {
                const response = await fetch(endpoint, { headers, signal: controller.signal })
                if (!response.ok) throw new Error(String(response.status))
                const models = getNestedValue(await response.json(), template.model.modelListParser)
                if (!Array.isArray(models)) throw new Error()
                if (!controller.signal.aborted) setResult({ request, models, status: 'ready' })
            } catch {
                if (!controller.signal.aborted) setResult({ request, models: [], status: 'failed' })
            }
        }, 500)
        return () => {
            clearTimeout(timer)
            controller.abort()
        }
    }, [enabled, request, template, endpoint, key])
    const current = enabled && result?.request === request
    return {
        models: current ? result.models : [],
        // eslint-disable-next-line i18next/no-literal-string -- Status identifiers select translated messages.
        status: !enabled ? 'idle' : current ? result.status : 'loading',
        retry: () => setAttempt((previous) => previous + 1),
    }
}

export default ConnectionForm
