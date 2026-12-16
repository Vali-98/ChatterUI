import { useEffect, useMemo, useState } from 'react'

export function useBrowserPage<T>(
    url: string | undefined,
    load: (url: string, signal: AbortSignal) => Promise<{ items: T[]; next?: string }>
) {
    const [attempt, setAttempt] = useState(0)
    const request = useMemo(() => ({ url, attempt }), [url, attempt])
    const [result, setResult] = useState<{
        request: typeof request
        items: T[]
        next?: string
        error?: boolean
        pageError?: boolean
    }>()
    const [page, setPage] = useState<{ url: string; request: typeof request }>()
    useEffect(() => {
        if (!request.url) return
        const controller = new AbortController()
        const timer = setTimeout(() => {
            load(request.url!, controller.signal).then(
                (data) => {
                    if (!controller.signal.aborted) setResult({ request, ...data })
                },
                () => {
                    if (!controller.signal.aborted) setResult({ request, items: [], error: true })
                }
            )
        }, 350)
        return () => {
            clearTimeout(timer)
            controller.abort()
        }
    }, [request, load])
    useEffect(() => {
        if (!page || page.request !== request || !request.url) return
        const controller = new AbortController()
        load(page.url, controller.signal).then(
            (data) => {
                if (controller.signal.aborted) return
                setResult((previous) =>
                    previous?.request === request
                        ? {
                              request,
                              items: [...previous.items, ...data.items],
                              next: data.next,
                          }
                        : previous
                )
                setPage(undefined)
            },
            () => {
                if (!controller.signal.aborted) {
                    setResult((previous) =>
                        previous?.request === request ? { ...previous, pageError: true } : previous
                    )
                    setPage(undefined)
                }
            }
        )
        return () => controller.abort()
    }, [page, request, load])
    const current = result?.request === request ? result : undefined
    return {
        items: current?.items ?? [],
        loading: !!url && !current,
        error: current?.error,
        pageError: current?.pageError,
        next: current?.next,
        loadingMore: page?.request === request,
        retry: () => setAttempt((value) => value + 1),
        more: () => {
            if (current?.next && page?.request !== request) setPage({ url: current.next, request })
        },
    }
}
