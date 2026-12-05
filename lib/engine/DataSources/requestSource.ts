import type { DataSource, DataSourceResult, SourceContext } from './types'
import type { APIConfiguration } from '../API/APIBuilder.types'

// Reserve fixed request content using the ordinary source budget before history fitting.
export const createRequestSource = async (
    context: SourceContext & { completionType: APIConfiguration['request']['completionType'] },
    name: string,
    content: string,
    location: 'before_system' | 'afterLast',
    role: 'user' | 'assistant' = 'user'
): Promise<DataSource> => {
    const tokenLength = await context.tokenizer(content)
    const cache = context.cache.instructCache
    const formatting =
        location === 'before_system'
            ? await context.tokenizer('\n')
            : context.completionType.type === 'chatCompletions'
              ? 0
              : role === 'assistant'
                ? cache.last_output_prefix_length
                : cache.input_prefix_length + cache.input_suffix_length
    const result: DataSourceResult = {
        source: name,
        content,
        role,
        tokenLength,
        position: { type: 'relative', location },
    }
    return {
        name,
        priority: 0,
        tokenBudget: tokenLength + formatting,
        retrieve: async () => [result],
    }
}
