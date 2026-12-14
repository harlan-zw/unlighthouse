import type { Auditor, AuditorReport } from '@unlighthouse/contracts/ports'
import { createLighthouseContainerServer } from '@unlighthouse/lighthouse-container/server'
import { toWebHandler } from 'h3'
import { describe, expect, it, vi } from 'vitest'

function createAuditor() {
  const report = {
    requestedUrl: 'https://example.com/',
    finalUrl: 'https://example.com/',
    lighthouseVersion: '13.4.0',
    categories: {
      performance: { score: 1 },
    },
    audits: {},
  } satisfies AuditorReport
  const audit = vi.fn(async () => report)
  const auditor: Auditor = {
    capabilities: {
      reliablePerfScores: true,
      reliableFieldData: false,
      supportsThrottling: true,
      categories: ['performance'],
    },
    audit,
  }
  return { audit, auditor, report }
}

describe('lighthouse container server', () => {
  it('serves health without loading the auditor', async () => {
    const getAuditor = vi.fn(async () => createAuditor().auditor)
    const handler = toWebHandler(createLighthouseContainerServer({
      token: 'shared-token',
      auditorConfigured: false,
      getAuditor,
      nodeVersion: '24.test',
    }))

    const response = await handler(new Request('http://container.test/health'))

    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toEqual({
      ok: true,
      service: 'unlighthouse-lighthouse',
      node: '24.test',
    })
    expect(getAuditor).not.toHaveBeenCalled()
  })

  it('rejects audit requests when the runtime is not configured', async () => {
    const getAuditor = vi.fn(async () => createAuditor().auditor)
    const handler = toWebHandler(createLighthouseContainerServer({
      token: '',
      auditorConfigured: false,
      getAuditor,
      nodeVersion: '24.test',
    }))

    const response = await handler(new Request('http://container.test/audit', {
      method: 'POST',
      body: JSON.stringify({ url: 'https://example.com/' }),
      headers: { 'content-type': 'application/json' },
    }))

    expect(response.status).toBe(503)
    expect(getAuditor).not.toHaveBeenCalled()
  })

  it('authenticates and forwards audit options', async () => {
    const { audit, auditor, report } = createAuditor()
    const getAuditor = vi.fn(async () => auditor)
    const handler = toWebHandler(createLighthouseContainerServer({
      token: 'shared-token',
      auditorConfigured: true,
      getAuditor,
      nodeVersion: '24.test',
    }))

    const response = await handler(new Request('http://container.test/audit', {
      method: 'POST',
      headers: {
        'authorization': 'Bearer shared-token',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        url: 'https://example.com/',
        device: 'desktop',
        config: { extends: 'lighthouse:default' },
        flags: {
          onlyCategories: ['performance'],
        },
      }),
    }))

    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toEqual(report)
    expect(getAuditor).toHaveBeenCalledOnce()
    expect(audit).toHaveBeenCalledWith('https://example.com/', undefined, {
      device: 'desktop',
      lighthouseConfig: { extends: 'lighthouse:default' },
      lighthouseFlags: {
        onlyCategories: ['performance'],
      },
    })
  })

  it('rejects malformed audit options before loading the auditor', async () => {
    const getAuditor = vi.fn(async () => createAuditor().auditor)
    const handler = toWebHandler(createLighthouseContainerServer({
      token: 'shared-token',
      auditorConfigured: true,
      getAuditor,
      nodeVersion: '24.test',
    }))

    const response = await handler(new Request('http://container.test/audit', {
      method: 'POST',
      headers: {
        'authorization': 'Bearer shared-token',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        url: 'https://example.com/',
        device: 'tablet',
        flags: ['performance'],
      }),
    }))

    expect(response.status).toBe(400)
    await expect(response.json()).resolves.toEqual({ error: 'invalid audit request' })
    expect(getAuditor).not.toHaveBeenCalled()
  })

  it('rejects an invalid bearer token before loading the auditor', async () => {
    const getAuditor = vi.fn(async () => createAuditor().auditor)
    const handler = toWebHandler(createLighthouseContainerServer({
      token: 'shared-token',
      auditorConfigured: true,
      getAuditor,
      nodeVersion: '24.test',
    }))

    const response = await handler(new Request('http://container.test/audit', {
      method: 'POST',
      headers: {
        'authorization': 'Bearer wrong-token',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ url: 'https://example.com/' }),
    }))

    expect(response.status).toBe(401)
    expect(getAuditor).not.toHaveBeenCalled()
  })

  it('strips extracted, lhrGzip, and auditor enrichments from the /audit response', async () => {
    const { auditor, report } = createAuditor()
    const enrichedReport: AuditorReport = {
      ...report,
      extracted: {
        url: 'https://example.com/' as never,
        path: '/',
        routeName: null,
        scorePerformance: 1,
        scoreAccessibility: null,
        scoreSeo: null,
        scoreBestPractices: null,
        scoreAgenticBrowsing: null,
        lcp: null,
        cls: null,
        inp: null,
        fcp: null,
        ttfb: null,
        tbt: null,
        si: null,
        lighthouseVersion: '13.4.0',
        auditor: 'cdp-connect',
        capturedAt: '2026-01-01T00:00:00.000Z',
      },
      lhrGzip: new Uint8Array([31, 139, 8, 0]),
      auditor: 'cdp-connect',
    }
    const audit = vi.fn(async () => enrichedReport)
    const handler = toWebHandler(createLighthouseContainerServer({
      token: 'shared-token',
      auditorConfigured: true,
      getAuditor: async () => ({ ...auditor, audit }),
      nodeVersion: '24.test',
    }))

    const response = await handler(new Request('http://container.test/audit', {
      method: 'POST',
      headers: {
        'authorization': 'Bearer shared-token',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ url: 'https://example.com/' }),
    }))

    expect(response.status).toBe(200)
    const payload = await response.json() as Record<string, unknown>
    expect(payload).toEqual(report)
    expect(payload).not.toHaveProperty('extracted')
    expect(payload).not.toHaveProperty('lhrGzip')
    expect(payload).not.toHaveProperty('auditor')
  })

  it('rejects empty or whitespace-only tokens when auditorConfigured is true', () => {
    const getAuditor = vi.fn(async () => createAuditor().auditor)

    expect(() => createLighthouseContainerServer({
      token: '',
      auditorConfigured: true,
      getAuditor,
      nodeVersion: '24.test',
    })).toThrow()

    expect(() => createLighthouseContainerServer({
      token: '   \t\n ',
      auditorConfigured: true,
      getAuditor,
      nodeVersion: '24.test',
    })).toThrow()
  })

  it('rejects non-http(s) audit URLs with 400 before loading the auditor', async () => {
    const getAuditor = vi.fn(async () => createAuditor().auditor)
    const handler = toWebHandler(createLighthouseContainerServer({
      token: 'shared-token',
      auditorConfigured: true,
      getAuditor,
      nodeVersion: '24.test',
    }))

    for (const url of [
      'file:///etc/passwd',
      'javascript:alert(1)',
      'chrome://settings',
      'data:text/html,<h1>hi</h1>',
      'ftp://example.com/file',
      'not-a-valid-url',
    ]) {
      const response = await handler(new Request('http://container.test/audit', {
        method: 'POST',
        headers: {
          'authorization': 'Bearer shared-token',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ url }),
      }))

      expect(response.status, `expected 400 for ${url}`).toBe(400)
      await expect(response.json()).resolves.toEqual({ error: 'invalid audit request' })
    }
    expect(getAuditor).not.toHaveBeenCalled()
  })

  it('rejects oversized audit request bodies with 413 before loading the auditor', async () => {
    const getAuditor = vi.fn(async () => createAuditor().auditor)
    const handler = toWebHandler(createLighthouseContainerServer({
      token: 'shared-token',
      auditorConfigured: true,
      getAuditor,
      nodeVersion: '24.test',
    }))
    const oversizedBody = JSON.stringify({
      url: `https://example.com/${'a'.repeat(70 * 1024)}`,
    })

    const response = await handler(new Request('http://container.test/audit', {
      method: 'POST',
      headers: {
        'authorization': 'Bearer shared-token',
        'content-type': 'application/json',
      },
      body: oversizedBody,
    }))

    expect(response.status).toBe(413)
    expect(getAuditor).not.toHaveBeenCalled()
  })

  it('rejects disallowed Lighthouse flags and config keys with 400', async () => {
    const getAuditor = vi.fn(async () => createAuditor().auditor)
    const handler = toWebHandler(createLighthouseContainerServer({
      token: 'shared-token',
      auditorConfigured: true,
      getAuditor,
      nodeVersion: '24.test',
    }))

    const rejectedPayloads = [
      JSON.stringify({
        url: 'https://example.com/',
        flags: { port: 9222 },
      }),
      JSON.stringify({
        url: 'https://example.com/',
        flags: { output: 'html' },
      }),
      JSON.stringify({
        url: 'https://example.com/',
        flags: {
          chromeFlags: ['--no-sandbox'],
        },
      }),
      JSON.stringify({
        url: 'https://example.com/',
        flags: { auditMode: '/tmp/artifacts' },
      }),
      JSON.stringify({
        url: 'https://example.com/',
        flags: { gatherMode: '/tmp/artifacts' },
      }),
      JSON.stringify({
        url: 'https://example.com/',
        flags: { artifacts: '/tmp/artifacts' },
      }),
      '{"url":"https://example.com/","flags":{"__proto__":{"polluted":true}}}',
      '{"url":"https://example.com/","flags":{"constructor":{"prototype":{}}}}',
      '{"url":"https://example.com/","flags":{"prototype":{}}}',
      JSON.stringify({
        url: 'https://example.com/',
        config: { artifacts: [] },
      }),
      JSON.stringify({
        url: 'https://example.com/',
        config: {
          audits: ['./evil.js'],
        },
      }),
      JSON.stringify({
        url: 'https://example.com/',
        config: { extends: './evil-config.js' },
      }),
      JSON.stringify({
        url: 'https://example.com/',
        config: {
          settings: { auditMode: '/tmp' },
        },
      }),
      '{"url":"https://example.com/","config":{"__proto__":{"polluted":true}}}',
    ]

    for (const payload of rejectedPayloads) {
      const response = await handler(new Request('http://container.test/audit', {
        method: 'POST',
        headers: {
          'authorization': 'Bearer shared-token',
          'content-type': 'application/json',
        },
        body: payload,
      }))

      expect(response.status, `expected 400 for ${payload}`).toBe(400)
      await expect(response.json()).resolves.toEqual({ error: 'invalid audit request' })
    }
    expect(getAuditor).not.toHaveBeenCalled()
  })
})
