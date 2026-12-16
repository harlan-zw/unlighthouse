import { describe, expect, it, vi } from 'vitest'
import { publishExtension } from '../scripts/publish-extension'

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

/** A fake Chrome Web Store at the fetch boundary. */
function fakeStore(routes: Record<string, (init?: RequestInit) => Response | Response[]>) {
  const calls: string[] = []
  const queues = new Map<string, Response[]>()
  const fetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    const key = Object.keys(routes).find(suffix => url.endsWith(suffix))!
    calls.push(key)
    if (!queues.has(key)) {
      const result = routes[key]!(init)
      queues.set(key, Array.isArray(result)
        ? result
        : [result])
    }
    const queue = queues.get(key)!
    return queue.length > 1
      ? queue.shift()!
      : queue[0]!.clone()
  })
  return { fetch: fetch as unknown as typeof globalThis.fetch, calls }
}

const base = {
  token: 't',
  publisherId: 'p',
  itemId: 'i',
  zip: new Uint8Array([1, 2, 3]),
  sleep: async () => {},
}

describe('publishing the extension', () => {
  it('uploads, waits for processing, then submits for review', async () => {
    const store = fakeStore({
      ':fetchStatus': () => [
        json({}),
        json({ lastAsyncUploadState: 'SUCCEEDED' }),
      ],
      ':upload': () => json({ uploadState: 'IN_PROGRESS' }),
      ':publish': () => json({ state: 'PENDING_REVIEW' }),
    })

    const result = await publishExtension({ ...base, fetch: store.fetch })

    expect(result).toEqual({ _tag: 'Submitted', version: null, state: 'PENDING_REVIEW' })
    expect(store.calls).toEqual([
      ':fetchStatus',
      ':upload',
      ':fetchStatus',
      ':publish',
    ])
  })

  it('stops before uploading when a submission is already under review', async () => {
    const store = fakeStore({
      ':fetchStatus': () => json({
        submittedItemRevisionStatus: { state: 'PENDING_REVIEW' },
      }),
    })

    expect(await publishExtension({ ...base, fetch: store.fetch })).toEqual({ _tag: 'ReviewPending', version: null })
    expect(store.calls).toEqual([':fetchStatus'])
  })

  it('reports a failed upload without publishing', async () => {
    const store = fakeStore({
      ':fetchStatus': () => json({}),
      ':upload': () => json({ uploadState: 'FAILED' }),
    })

    const result = await publishExtension({ ...base, fetch: store.fetch })

    expect(result).toMatchObject({ _tag: 'Failed', step: 'upload' })
    expect(store.calls).not.toContain(':publish')
  })

  it('reports the API error message', async () => {
    const store = fakeStore({
      ':fetchStatus': () => json({
        error: { message: 'Permission denied' },
      }, 403),
    })

    expect(await publishExtension({ ...base, fetch: store.fetch })).toEqual({ _tag: 'Failed', step: 'status', message: 'HTTP 403: Permission denied' })
  })
})
