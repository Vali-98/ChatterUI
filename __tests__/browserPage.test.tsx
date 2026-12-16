import { act, useEffect } from 'react'

import { useBrowserPage } from '../lib/hooks/useBrowserPage'

const { create } = require('react-test-renderer')
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
type Page = { items: string[]; next?: string }
const load = jest.fn<Promise<Page>, [string, AbortSignal]>()
let result: ReturnType<typeof useBrowserPage<string>>
let screen: ReturnType<typeof create>
const Harness = ({ url }: { url?: string }) => {
    const value = useBrowserPage(url, load)
    useEffect(() => {
        result = value
    }, [value])
    return null
}
const advance = () =>
    act(async () => {
        await jest.advanceTimersByTimeAsync(350)
    })
beforeEach(() => {
    jest.useFakeTimers()
    load.mockReset()
    act(() => {
        screen = create(<Harness />)
    })
})
afterEach(() => {
    act(() => screen.unmount())
    jest.useRealTimers()
})
test('blank searches do not fetch and changed queries cancel and discard stale responses', async () => {
    await advance()
    expect(load).not.toHaveBeenCalled()
    let finishOld!: (page: Page) => void
    load.mockImplementationOnce(
        () =>
            new Promise((resolve) => {
                finishOld = resolve
            })
    )
    load.mockResolvedValueOnce({ items: ['new'] })
    act(() => screen.update(<Harness url="old" />))
    await advance()
    const signal = load.mock.calls[0][1]
    act(() => screen.update(<Harness url="new" />))
    expect(signal.aborted).toBe(true)
    await advance()
    await act(async () => finishOld({ items: ['old'] }))
    expect(result.items).toEqual(['new'])
})
test('failed additional pages preserve results and retry appends without duplicating pending requests', async () => {
    load.mockResolvedValueOnce({ items: ['first'], next: 'page2' })
    load.mockRejectedValueOnce(new Error('offline'))
    load.mockResolvedValueOnce({ items: ['second'] })
    act(() => screen.update(<Harness url="search" />))
    await advance()
    await act(async () => result.more())
    expect(result.items).toEqual(['first'])
    expect(result.pageError).toBe(true)
    await act(async () => {
        result.more()
        result.more()
    })
    expect(result.items).toEqual(['first', 'second'])
    expect(load).toHaveBeenCalledTimes(3)
    expect(result.next).toBeUndefined()
})
