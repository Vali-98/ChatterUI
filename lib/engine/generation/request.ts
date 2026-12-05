import type { CompletionTimings } from '@db/schema'

import type { GenerationFields } from './fields'
import { executeLocalRequest } from './local'
import { executeRequest, type APIRequestParams } from '../API/APIBuilder'
import { formatLocalContinuation } from '../Local/format'

export type GenerationRequest = Pick<
    APIRequestParams,
    'prompt' | 'signal' | 'onData' | 'onComplete' | 'onCancel' | 'onFinishReason'
> & {
    onTimings?: (timings: CompletionTimings) => void
}

export async function executeGeneration(fields: GenerationFields, request: GenerationRequest) {
    if (fields.mode === 'local') return executeLocalRequest(fields, request)
    return executeRequest({ ...fields, ...request, showErrorToast: false })
}

export async function continueGeneration(fields: GenerationFields, request: GenerationRequest) {
    if (fields.mode === 'local')
        return executeLocalRequest(fields, request, formatLocalContinuation)
    return executeRequest({ ...fields, ...request, showErrorToast: false })
}
