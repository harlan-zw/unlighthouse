import type { ContainerNamespaceLike, ContainerStubLike } from '@unlighthouse/cloudflare/auditors/container'
import { createContainerLighthouseAuditor } from '@unlighthouse/cloudflare/auditors/container'
import { decompressLhr } from '@unlighthouse/core/report'
import { describe, expect, it, vi } from 'vitest'

describe('container Lighthouse auditor', () => {
  it('maps an audit request onto the named Container stub', async () => {
    const fetch = vi.fn(async () => ({
      ok: false,
      status: 503,
      text: async () => 'container unavailable',
      json: async () => ({}),
    }))
    const stub: ContainerStubLike = { fetch }
    const getByName = vi.fn(() => stub)
    const container: ContainerNamespaceLike = {
      getByName,
      idFromName: () => {
        throw new Error('classic lookup should not run')
      },
      get: () => {
        throw new Error('classic lookup should not run')
      },
    }
    const auditor = createContainerLighthouseAuditor({
      container,
      token: 'shared-token',
      instanceName: 'scan-123',
      timeoutMs: 42_000,
    })

    await expect(auditor.audit('https://example.com/', undefined, {
      device: 'desktop',
      lighthouseConfig: { extends: 'lighthouse:default' },
      lighthouseFlags: {
        onlyCategories: ['seo'],
      },
    })).rejects.toMatchObject({
      code: 'INFRA_RETRYABLE',
      details: { status: 503, body: 'container unavailable' },
    })

    expect(getByName).toHaveBeenCalledWith('scan-123')
    expect(fetch).toHaveBeenCalledWith('https://container.internal/audit', expect.objectContaining({
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'authorization': 'Bearer shared-token',
      },
      body: JSON.stringify({
        url: 'https://example.com/',
        config: { extends: 'lighthouse:default' },
        flags: {
          onlyCategories: ['seo'],
        },
        device: 'desktop',
      }),
    }))
  })

  it('omits the config when the caller supplies none', async () => {
    const fetch = vi.fn(async (_input: string, _init?: { body: string }) => ({
      ok: false,
      status: 503,
      text: async () => '',
      json: async () => ({}),
    }))
    const auditor = createContainerLighthouseAuditor({
      container: {
        getByName: () => ({ fetch }),
        idFromName: name => name,
        get: () => ({ fetch }),
      },
      token: 'shared-token',
    })

    await expect(auditor.audit('https://example.com/', undefined, { device: 'mobile' })).rejects.toThrow()

    expect(JSON.parse(fetch.mock.calls[0]![1]!.body)).toEqual({
      url: 'https://example.com/',
      flags: {},
      device: 'mobile',
    })
  })

  it('supports the classic Durable Object namespace lookup', async () => {
    const stub: ContainerStubLike = {
      fetch: async () => ({
        ok: true,
        status: 200,
        text: async () => '',
        json: async () => ({ invalid: true }),
      }),
    }
    const idFromName = vi.fn((name: string) => `id:${name}`)
    const get = vi.fn(() => stub)
    const auditor = createContainerLighthouseAuditor({
      container: { idFromName, get },
      token: 'shared-token',
    })

    await expect(auditor.audit('https://example.com/')).rejects.toMatchObject({
      code: 'INFRA_RETRYABLE',
      message: 'LighthouseContainer returned an invalid LHR',
    })
    expect(idFromName).toHaveBeenCalledWith('default')
    expect(get).toHaveBeenCalledWith('id:default')
  })

  it('defensively strips extracted, lhrGzip, and auditor from container responses', async () => {
    const stub: ContainerStubLike = {
      fetch: async () => ({
        ok: true,
        status: 200,
        text: async () => '',
        json: async () => ({
          requestedUrl: 'https://example.com/',
          finalUrl: 'https://example.com/',
          lighthouseVersion: '13.4.0',
          categories: {
            performance: { score: 0.91 },
          },
          audits: {},
          extracted: { stale: true },
          lhrGzip: { 0: 31, 1: 139, 2: 8, 3: 0 },
          auditor: 'cdp-connect',
        }),
      }),
    }
    const auditor = createContainerLighthouseAuditor({
      container: {
        getByName: () => stub,
        idFromName: name => name,
        get: () => stub,
      },
      token: 'shared-token',
    })

    const report = await auditor.audit('https://example.com/')

    expect(report.auditor).toBe('remote-lighthouse')
    expect(report.extracted?.scorePerformance).toBe(0.91)
    expect(report.lhrGzip).toBeInstanceOf(Uint8Array)
    const persistedLhr = decompressLhr(report.lhrGzip!) as Record<string, unknown>
    expect(persistedLhr).not.toHaveProperty('extracted')
    expect(persistedLhr).not.toHaveProperty('lhrGzip')
    expect(persistedLhr).not.toHaveProperty('auditor')
  })

  it('passes an AbortSignal timeout to stub.fetch and combines with caller signal', async () => {
    let observedSignal: AbortSignal | undefined
    const fetch = vi.fn(async (_input: string, init?: { signal?: AbortSignal }) => {
      observedSignal = init?.signal
      if (!init?.signal)
        throw new Error('missing AbortSignal')
      return await new Promise<never>((_resolve, reject) => {
        init.signal!.addEventListener('abort', () => reject(init.signal?.reason), { once: true })
      })
    })
    const stub: ContainerStubLike = { fetch }
    const container: ContainerNamespaceLike = {
      getByName: () => stub,
      idFromName: name => name,
      get: () => stub,
    }
    const auditor = createContainerLighthouseAuditor({
      container,
      token: 'shared-token',
      timeoutMs: 25,
    })

    // Timeout fires even without a caller-provided signal.
    await expect(auditor.audit('https://example.com/')).rejects.toThrow()
    expect(observedSignal).toBeInstanceOf(AbortSignal)
    expect(observedSignal?.aborted).toBe(true)

    // Caller abort propagates when combined with timeoutMs.
    const caller = new AbortController()
    const pending = auditor.audit('https://example.com/', undefined, { signal: caller.signal })
    caller.abort(new Error('caller cancelled'))
    await expect(pending).rejects.toThrow('caller cancelled')
  })
})
