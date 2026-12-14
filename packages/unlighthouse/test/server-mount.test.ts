import type { ResolvedUserConfig, RuntimeSettings } from '@unlighthouse/contracts'
import type { HandlerCtx } from '@unlighthouse/core/api/handlers'
import type { ServerHookMap } from '../src/server-hooks'
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { memoryStorage } from '@unlighthouse/core/storage/memory'
import { H3, toWebHandler } from 'h3'
import { createHooks } from 'hookable'
import { afterEach, describe, expect, it } from 'vitest'
import { defaultConfig } from '../src/constants'
import { mountServer } from '../src/server'

const TOKEN = 'mount-test-token-32chars-xxxxxxxxxxxxxxx'
const tempDirs: string[] = []

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir)
      rmSync(dir, { recursive: true, force: true })
  }
})

async function createMountedHandler(opts: {
  apiPrefix?: string
  routerPrefix?: string
  env?: NodeJS.ProcessEnv
  site?: string
}) {
  const clientDir = mkdtempSync(join(tmpdir(), 'unlighthouse-mount-test-'))
  tempDirs.push(clientDir)
  writeFileSync(join(clientDir, 'index.html'), '<!doctype html><html><body>dashboard</body></html>')

  const storage = memoryStorage()
  const resolvedConfig = {
    ...defaultConfig,
    root: clientDir,
    site: opts.site ?? 'https://example.com',
    routerPrefix: opts.routerPrefix ?? '/',
    apiPrefix: opts.apiPrefix ?? '/api',
    debug: false,
  } as unknown as ResolvedUserConfig

  const runtimeSettings = {
    moduleWorkingDir: clientDir,
    configCacheKey: 'test',
    currentScanId: null,
    siteUrl: new URL(resolvedConfig.site),
    serverUrl: 'http://localhost:5678',
    apiUrl: 'http://localhost:5678/api',
    apiPath: resolvedConfig.apiPrefix,
    hasRouteDefinitions: false,
    websocketUrl: 'ws://localhost:5678/api/ws',
    generatedClientPath: clientDir,
    clientUrl: 'http://localhost:5678',
    resolvedClientPath: clientDir,
    outputPath: clientDir,
  } as unknown as RuntimeSettings

  const handlerCtx = {
    core: {
      run: () => {
        throw new Error('not implemented in mount test')
      },
      session: () => null,
    },
    auditor: {
      name: 'mock',
      audit: async () => {
        throw new Error('not implemented in mount test')
      },
    },
    storage,
    config: resolvedConfig,
    version: '1.0.0-test',
  } as unknown as HandlerCtx

  const app = new H3()
  await mountServer({
    resolvedConfig,
    runtimeSettings,
    env: opts.env ?? {},
    hooks: createHooks<ServerHookMap>(),
    ws: null,
  }, app, { handlerCtx })

  return toWebHandler(app)
}

describe('mountServer — custom apiPrefix alignment', () => {
  it('mounts apiRouter at custom apiPrefix and does not expose an ungated /api fallback', async () => {
    const handler = await createMountedHandler({
      apiPrefix: '/custom-api',
      env: { UNLIGHTHOUSE_API_TOKEN: TOKEN },
    })

    // Hardcoded /api/... must NOT serve API routes or bypass auth/origin gates.
    const legacyHealth = await handler(new Request('http://localhost:5678/api/health', {
      headers: { host: 'localhost:5678' },
    }))
    expect(legacyHealth.status).toBe(404)

    const legacyApi = await handler(new Request('http://localhost:5678/api/manifest', {
      headers: { host: 'localhost:5678' },
    }))
    expect(legacyApi.status).toBe(404)

    // Custom apiPrefix is gated by Bearer auth and Origin checks.
    const unauth = await handler(new Request('http://localhost:5678/custom-api/manifest', {
      headers: { host: 'localhost:5678' },
    }))
    expect(unauth.status).toBe(401)

    const crossOrigin = await handler(new Request('http://localhost:5678/custom-api/manifest', {
      headers: {
        host: 'localhost:5678',
        origin: 'https://evil.example',
        authorization: `Bearer ${TOKEN}`,
      },
    }))
    expect(crossOrigin.status).toBe(403)

    // Custom apiPrefix serves API routes when authenticated and same-origin.
    const health = await handler(new Request('http://localhost:5678/custom-api/health', {
      headers: { host: 'localhost:5678' },
    }))
    expect(health.status).toBe(200)

    const authed = await handler(new Request('http://localhost:5678/custom-api/manifest', {
      headers: {
        host: 'localhost:5678',
        origin: 'http://localhost:5678',
        authorization: `Bearer ${TOKEN}`,
      },
    }))
    expect(authed.status).toBe(200)
  })

  it('normalizes apiPrefix missing leading slash or with trailing slash', async () => {
    const handler = await createMountedHandler({
      apiPrefix: 'v2-api/',
      env: { UNLIGHTHOUSE_API_TOKEN: TOKEN },
    })

    const legacyHealth = await handler(new Request('http://localhost:5678/api/health', {
      headers: { host: 'localhost:5678' },
    }))
    expect(legacyHealth.status).toBe(404)

    const customHealth = await handler(new Request('http://localhost:5678/v2-api/health', {
      headers: { host: 'localhost:5678' },
    }))
    expect(customHealth.status).toBe(200)
  })
})

describe('mountServer — CORS allowlist and token-mode origins pass origin gate', () => {
  it('allows explicitly configured UNLIGHTHOUSE_CORS_ORIGINS through the API origin gate', async () => {
    const handler = await createMountedHandler({
      env: {
        UNLIGHTHOUSE_API_TOKEN: TOKEN,
        UNLIGHTHOUSE_CORS_ORIGINS: 'https://dashboard.example.com/',
      },
    })

    const allowed = await handler(new Request('http://localhost:5678/api/manifest', {
      headers: {
        host: 'localhost:5678',
        origin: 'https://dashboard.example.com',
        authorization: `Bearer ${TOKEN}`,
      },
    }))
    expect(allowed.status).toBe(200)
    expect(allowed.headers.get('access-control-allow-origin')).toBe('https://dashboard.example.com')

    const denied = await handler(new Request('http://localhost:5678/api/manifest', {
      headers: {
        host: 'localhost:5678',
        origin: 'https://evil.example.com',
        authorization: `Bearer ${TOKEN}`,
      },
    }))
    expect(denied.status).toBe(403)
  })

  it('allows token-mode default localhost dashboard origins while rejecting other local ports', async () => {
    const handler = await createMountedHandler({
      env: {
        UNLIGHTHOUSE_API_TOKEN: TOKEN,
      },
    })

    const allowedLocal = await handler(new Request('http://localhost:5678/api/manifest', {
      headers: {
        host: 'localhost:5678',
        origin: 'http://localhost:3000',
        authorization: `Bearer ${TOKEN}`,
      },
    }))
    expect(allowedLocal.status).toBe(200)

    const allowedIpv4 = await handler(new Request('http://localhost:5678/api/manifest', {
      headers: {
        host: 'localhost:5678',
        origin: 'http://127.0.0.1:3000',
        authorization: `Bearer ${TOKEN}`,
      },
    }))
    expect(allowedIpv4.status).toBe(200)

    const deniedOtherPort = await handler(new Request('http://localhost:5678/api/manifest', {
      headers: {
        host: 'localhost:5678',
        origin: 'http://localhost:9999',
        authorization: `Bearer ${TOKEN}`,
      },
    }))
    expect(deniedOtherPort.status).toBe(403)
  })
})

describe('mountServer — trustProxy force-disables localBypass', () => {
  it('rejects unauthenticated proxied requests even when both TRUST_PROXY and LOCAL_BYPASS are set', async () => {
    const handler = await createMountedHandler({
      env: {
        UNLIGHTHOUSE_API_TOKEN: TOKEN,
        UNLIGHTHOUSE_TRUST_PROXY: '1',
        UNLIGHTHOUSE_LOCAL_BYPASS: '1',
      },
    })

    const res = await handler(new Request('http://localhost:5678/api/manifest', {
      headers: {
        'host': 'localhost:5678',
        'x-forwarded-for': '127.0.0.1',
      },
    }))
    expect(res.status).toBe(401)
  })
})

describe('mountServer — Sec-Fetch-Site CSRF, POST-only /__launch, and symlink containment', () => {
  it('rejects Sec-Fetch-Site: cross-site without Origin/Referer and rejects GET /__launch', async () => {
    const handler = await createMountedHandler({})

    const crossSite = await handler(new Request('http://localhost:5678/api/manifest', {
      headers: {
        'host': 'localhost:5678',
        'sec-fetch-site': 'cross-site',
      },
    }))
    expect(crossSite.status).toBe(403)

    const getLaunch = await handler(new Request('http://localhost:5678/api/__launch?file=index.html', {
      method: 'GET',
      headers: {
        host: 'localhost:5678',
        origin: 'http://localhost:5678',
      },
    }))
    expect(getLaunch.status).toBe(404)
  })

  it.skipIf(process.platform === 'win32')('refuses to serve a static file symlink pointing outside generatedClientPath', async () => {
    const outsideDir = mkdtempSync(join(tmpdir(), 'unlighthouse-outside-secret-'))
    tempDirs.push(outsideDir)
    const secretFile = join(outsideDir, 'secret.txt')
    writeFileSync(secretFile, 'top-secret-contents')

    const handler = await createMountedHandler({})
    // createMountedHandler pushes clientDir as the last tempDirs entry.
    const clientDir = tempDirs[tempDirs.length - 1]!
    symlinkSync(secretFile, join(clientDir, 'leak.txt'))

    const res = await handler(new Request('http://localhost:5678/leak.txt', {
      headers: { host: 'localhost:5678' },
    }))
    expect(res.status).toBe(404)
    expect(await res.text()).not.toContain('top-secret-contents')
  })
})
