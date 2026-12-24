// D-043 — SSRF policy hook on the Cloudflare host.
//
// `createCloudflareApp({ allowedTargets })` vets a caller-supplied `scan.start`
// `site` before any scan work starts. A multi-tenant deploy MUST supply it to
// stop the Worker being turned into an SSRF proxy at internal addresses. Core
// stays policy-free; the host must always supply this policy.
//
// The rejection path returns 403 before touching the rate-limiter / runner DOs,
// so a minimal env (D1 + R2 + stub DO namespaces) exercises it end-to-end.

import type { CloudflareEnv, CreateCloudflareAppOptions } from '../src/runtime'
import { createMockAuditor } from '@unlighthouse/core/auditors/mock'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { migrate } from '../../../packages/cloudflare/src/storage/d1-r2'
import { createTestD1, createTestR2 } from '../../../packages/cloudflare/test/helpers/d1-better-sqlite3'
import { createCloudflareApp } from '../src/runtime'
import { createAllowedTargetPolicy } from '../src/target-policy'

// Minimal Workers-runtime shim; the upstream interface includes platform-only
// members that this request-policy test never exercises.
const execCtx = {
  waitUntil() {},
  passThroughOnException() {},
} as unknown as ExecutionContext

// A rate-limiter DO namespace stub whose `fetch` returns a fixed decision, so
// the "allowed" path (which proceeds past the policy gate to the limiter) has a
// deterministic terminal status without wiring a real Durable Object.
function rateLimiterStub(decision: { ok: boolean, resetAt: number }): CloudflareEnv['RATE_LIMITER_DO'] {
  return {
    getByName: () => ({
      consume: async () => ({
        ...decision,
        remaining: decision.ok ? 9 : 0,
        limit: 10,
      }),
    }),
  }
}

function appOptions(allowedTargets: CreateCloudflareAppOptions['allowedTargets']): CreateCloudflareAppOptions {
  return {
    allowedTargets,
    authenticate: async () => ({ principal: 'test-user' }),
    auditorFactory: () => createMockAuditor(),
  }
}

function buildEnv(rateLimiter: CloudflareEnv['RATE_LIMITER_DO']): CloudflareEnv {
  return {
    DB: createTestD1().db,
    BLOBS: createTestR2(),
    RATE_LIMITER_DO: rateLimiter,
    // The tests that pass the limiter stop before Workflow creation.
    SCAN_WORKFLOW: {} as CloudflareEnv['SCAN_WORKFLOW'],
  } as CloudflareEnv
}

function scanStartReq(site: string): Request {
  return new Request('https://worker.example/api/scan/start', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ site }),
  })
}

describe('createCloudflareApp — allowedTargets SSRF hook', () => {
  beforeEach(() => vi.restoreAllMocks())

  it('rejects a disallowed target with 403 before starting a scan', async () => {
    const allowedTargets = vi.fn((url: string) => !url.includes('169.254.169.254'))
    const app = createCloudflareApp(buildEnv(rateLimiterStub({ ok: true, resetAt: 0 })), appOptions(allowedTargets))

    const res = await app.fetch(scanStartReq('http://169.254.169.254/latest/meta-data'), buildEnv(rateLimiterStub({ ok: true, resetAt: 0 })), execCtx)

    expect(res.status).toBe(403)
    expect((await res.json() as { error: string }).error).toBe('forbidden')
    expect(allowedTargets).toHaveBeenCalledWith('http://169.254.169.254/latest/meta-data')
  })

  it('lets an allowed target through the policy gate (reaches the rate limiter)', async () => {
    const allowedTargets = vi.fn(() => true)
    // Limiter denies → 429. Reaching a 429 proves the policy gate passed the
    // request through (a policy rejection would have been a 403 first).
    const env = buildEnv(rateLimiterStub({ ok: false, resetAt: Date.now() + 60_000 }))
    const app = createCloudflareApp(env, appOptions(allowedTargets))

    const res = await app.fetch(scanStartReq('https://example.com'), env, execCtx)

    expect(allowedTargets).toHaveBeenCalledWith('https://example.com')
    expect(res.status).toBe(429)
  })

  it('passes the requested maxRoutes to the scan Workflow', async () => {
    const create = vi.fn(async (_options: { params: { config: unknown } }) => ({ id: 'workflow' }))
    const env = {
      ...buildEnv(rateLimiterStub({ ok: true, resetAt: 0 })),
      SCAN_WORKFLOW: { create } as unknown as CloudflareEnv['SCAN_WORKFLOW'],
    }
    await migrate(env.DB)
    const app = createCloudflareApp(env, appOptions(() => true))

    const res = await app.fetch(new Request('https://worker.example/api/scan/start', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ site: 'https://example.com', maxRoutes: 10 }),
    }), env, execCtx)

    expect(res.status).toBe(200)
    expect(create.mock.calls[0]![0].params.config).toMatchObject({
      scanner: { maxRoutes: 10 },
    })
  })

  it('authenticates before reaching host policy or the limiter', async () => {
    const env = buildEnv(rateLimiterStub({ ok: false, resetAt: Date.now() + 60_000 }))
    const allowedTargets = vi.fn(() => true)
    const app = createCloudflareApp(env, {
      ...appOptions(allowedTargets),
      authenticate: async () => null,
    })

    const res = await app.fetch(scanStartReq('https://example.com/'), env, execCtx)

    expect(res.status).toBe(401)
    expect(allowedTargets).not.toHaveBeenCalled()
  })

  it('authenticates before serving static dashboard assets', async () => {
    const env = buildEnv(rateLimiterStub({ ok: true, resetAt: 0 }))
    const fetchAsset = vi.fn(async () => new Response('<html>private</html>'))
    env.ASSETS = { fetch: fetchAsset } as Fetcher
    const app = createCloudflareApp(env, {
      ...appOptions(() => true),
      authenticate: async () => null,
    })

    const res = await app.fetch(new Request('https://worker.example/'), env, execCtx)

    expect(res.status).toBe(401)
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(fetchAsset).not.toHaveBeenCalled()
  })

  it('marks authenticated dashboard assets private and uncacheable', async () => {
    const env = buildEnv(rateLimiterStub({ ok: true, resetAt: 0 }))
    env.ASSETS = {
      fetch: async () => new Response('<html>private</html>', {
        headers: { 'cache-control': 'public, max-age=31536000' },
      }),
    } as Fetcher
    const app = createCloudflareApp(env, appOptions(() => true))

    const res = await app.fetch(new Request('https://worker.example/'), env, execCtx)

    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('private, no-store')
  })

  it('enforces allowedTargets and rate limiting on GET /api/scan/preview', async () => {
    const allowedTargets = vi.fn((url: string) => !url.includes('169.254.169.254'))
    const env = buildEnv(rateLimiterStub({ ok: false, resetAt: Date.now() + 60_000 }))
    const app = createCloudflareApp(env, appOptions(allowedTargets))

    const blocked = await app.fetch(
      new Request('https://worker.example/api/scan/preview?site=http%3A%2F%2F169.254.169.254%2Flatest'),
      env,
      execCtx,
    )
    expect(blocked.status).toBe(403)
    expect(allowedTargets).toHaveBeenCalledWith('http://169.254.169.254/latest')

    const limited = await app.fetch(
      new Request('https://worker.example/api/scan/preview?site=https%3A%2F%2Fexample.com'),
      env,
      execCtx,
    )
    expect(limited.status).toBe(429)
  })

  it('enforces allowedTargets on scan.site and route URLs plus rate limiting on POST /api/scan/import', async () => {
    const allowedTargets = vi.fn((url: string) => !url.includes('169.254.169.254'))
    const env = buildEnv(rateLimiterStub({ ok: false, resetAt: Date.now() + 60_000 }))
    const app = createCloudflareApp(env, appOptions(allowedTargets))

    const payload = (site: string, routeUrl: string) => ({
      scan: {
        scanId: '11111111-1111-4111-8111-111111111111',
        siteId: null,
        site,
        mode: 'site',
        device: 'mobile',
        status: 'complete',
        startedAt: new Date().toISOString(),
        completedAt: new Date().toISOString(),
        ciBranch: null,
        ciCommit: null,
        ciCommitMessage: null,
        summary: null,
      },
      routes: [
        {
          url: routeUrl,
          path: '/',
          routeName: null,
          device: 'mobile',
          scorePerformance: 0.9,
          scoreAccessibility: 0.9,
          scoreSeo: 0.9,
          scoreBestPractices: 0.9,
          lcp: 1200,
          cls: 0.01,
          inp: 80,
          fcp: 800,
          ttfb: 150,
          tbt: 40,
          si: 1000,
          lighthouseVersion: '13.0.0',
          capturedAt: new Date().toISOString(),
        },
      ],
    })

    const badRoute = await app.fetch(new Request('https://worker.example/api/scan/import', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload('https://example.com', 'http://169.254.169.254/secret')),
    }), env, execCtx)
    expect(badRoute.status).toBe(403)

    const limited = await app.fetch(new Request('https://worker.example/api/scan/import', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload('https://example.com', 'https://example.com/')),
    }), env, execCtx)
    expect(limited.status).toBe(429)
  })

  it('enforces allowedTargets, rate limiting, and SCAN_WORKFLOW dispatch on history.rescan and scan.rescanAll', async () => {
    const allowedTargets = vi.fn((url: string) => !url.includes('169.254.169.254'))
    const createWorkflow = vi.fn(async () => ({ id: 'wf' }))
    const env = buildEnv(rateLimiterStub({ ok: true, resetAt: 0 }))
    await migrate(env.DB)
    env.SCAN_WORKFLOW = {
      create: createWorkflow,
      get: vi.fn(),
    } as unknown as CloudflareEnv['SCAN_WORKFLOW']
    const app = createCloudflareApp(env, appOptions(allowedTargets))

    // Seed an existing scan via scan.start (dispatched via workflow).
    const startRes = await app.fetch(scanStartReq('https://example.com'), env, execCtx)
    expect(startRes.status).toBe(200)
    const { scanId } = await startRes.json() as { scanId: string }
    createWorkflow.mockClear()

    // Disallowed overrideSite on history.rescan → 403.
    const blockedHistory = await app.fetch(new Request('https://worker.example/api/history/rescan', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ scanId, overrideSite: 'http://169.254.169.254/meta' }),
    }), env, execCtx)
    expect(blockedHistory.status).toBe(403)
    expect(createWorkflow).not.toHaveBeenCalled()

    // Allowed history.rescan → dispatches via SCAN_WORKFLOW (200).
    const okHistory = await app.fetch(new Request('https://worker.example/api/history/rescan', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ scanId }),
    }), env, execCtx)
    expect(okHistory.status).toBe(200)
    expect(createWorkflow).toHaveBeenCalledTimes(1)

    // Allowed scan.rescanAll → dispatches via SCAN_WORKFLOW (200).
    createWorkflow.mockClear()
    const okRescanAll = await app.fetch(new Request('https://worker.example/api/scan/rescanAll', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ scanId }),
    }), env, execCtx)
    expect(okRescanAll.status).toBe(200)
    expect(createWorkflow).toHaveBeenCalledTimes(1)

    // Rate-limited scan.rescanAll → 429.
    const limitedEnv = {
      ...env,
      RATE_LIMITER_DO: rateLimiterStub({ ok: false, resetAt: Date.now() + 60_000 }),
    }
    const limitedRescanAll = await app.fetch(new Request('https://worker.example/api/scan/rescanAll', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ scanId }),
    }), limitedEnv, execCtx)
    expect(limitedRescanAll.status).toBe(429)
  })

  it('enforces allowedTargets, rate limiting, and rejects in-isolate POST /api/route/rescan with 501', async () => {
    const allowedTargets = vi.fn((url: string) => !url.includes('169.254.169.254'))
    const env = buildEnv(rateLimiterStub({ ok: true, resetAt: 0 }))
    const app = createCloudflareApp(env, appOptions(allowedTargets))

    const blocked = await app.fetch(new Request('https://worker.example/api/route/rescan', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        scanId: '11111111-1111-4111-8111-111111111111',
        url: 'http://169.254.169.254/latest',
      }),
    }), env, execCtx)
    expect(blocked.status).toBe(403)

    const limitedEnv = buildEnv(rateLimiterStub({ ok: false, resetAt: Date.now() + 60_000 }))
    const limited = await app.fetch(new Request('https://worker.example/api/route/rescan', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        scanId: '11111111-1111-4111-8111-111111111111',
        url: 'https://example.com/',
      }),
    }), limitedEnv, execCtx)
    expect(limited.status).toBe(429)

    const unsupported = await app.fetch(new Request('https://worker.example/api/route/rescan', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        scanId: '11111111-1111-4111-8111-111111111111',
        url: 'https://example.com/',
      }),
    }), env, execCtx)
    expect(unsupported.status).toBe(501)
  })

  it('enforces SSRF, rate-limit, and Workflow gates when request paths carry trailing slashes', async () => {
    const allowedTargets = vi.fn((url: string) => !url.includes('169.254.169.254'))
    const env = buildEnv(rateLimiterStub({ ok: false, resetAt: Date.now() + 60_000 }))
    const app = createCloudflareApp(env, appOptions(allowedTargets))

    const startBlocked = await app.fetch(new Request('https://worker.example/api/scan/start/', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ site: 'http://169.254.169.254/latest' }),
    }), env, execCtx)
    expect(startBlocked.status).toBe(403)

    const previewBlocked = await app.fetch(
      new Request('https://worker.example/api/scan/preview/?site=http%3A%2F%2F169.254.169.254%2Flatest'),
      env,
      execCtx,
    )
    expect(previewBlocked.status).toBe(403)

    const routeRescanBlocked = await app.fetch(new Request('https://worker.example/api/route/rescan/', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        scanId: '11111111-1111-4111-8111-111111111111',
        url: 'http://169.254.169.254/latest',
      }),
    }), env, execCtx)
    expect(routeRescanBlocked.status).toBe(403)
  })

  it('mounts the dashboard binary router under /api/dashboard/**', async () => {
    const env = buildEnv(rateLimiterStub({ ok: true, resetAt: 0 }))
    await migrate(env.DB)
    const app = createCloudflareApp(env, appOptions(() => true))

    const res = await app.fetch(
      new Request('https://worker.example/api/dashboard/screenshot/11111111-1111-4111-8111-111111111111/index'),
      env,
      execCtx,
    )
    expect(res.status).toBe(404)
    const body = await res.json() as { error?: string }
    expect(body.error).toBe('Route not found')
  })
})

describe('createAllowedTargetPolicy — IPv4-mapped IPv6', () => {
  it('rejects hex-canonicalized and dotted IPv4-mapped private IPv6 origins', () => {
    const privateOrigins = [
      'http://[::ffff:127.0.0.1]',
      'http://[::ffff:7f00:1]',
      'http://[::ffff:169.254.169.254]',
      'http://[::ffff:a9fe:a9fe]',
      'http://[::ffff:10.0.0.1]',
      'http://[::ffff:0a00:0001]',
      'http://[::ffff:192.168.1.1]',
      'http://[::ffff:c0a8:0101]',
      'http://[::ffff:172.16.0.1]',
      'http://[::ffff:ac10:0001]',
    ]
    for (const origin of privateOrigins) {
      expect(() => createAllowedTargetPolicy(origin), origin).toThrow()
    }
    const policy = createAllowedTargetPolicy('https://example.com')
    expect(policy('http://[::ffff:a9fe:a9fe]/latest/meta-data')).toBe(false)
    expect(policy('https://example.com/about')).toBe(true)
  })
})
