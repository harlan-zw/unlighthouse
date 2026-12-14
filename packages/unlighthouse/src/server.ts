import type { Logger, ResolvedUserConfig, RuntimeSettings } from '@unlighthouse/contracts'
import type { WS } from '@unlighthouse/core/api'
import type { HandlerCtx } from '@unlighthouse/core/api/handlers'
import type { H3Event } from 'h3'
import type { Hookable } from 'hookable'
import type { ServerHookMap } from './server-hooks'
import { createHash } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import { IncomingMessage } from 'node:http'
import { join } from 'node:path'
import { logOperationalWarn } from '@unlighthouse/contracts/logging'
import { createDashboardApi } from '@unlighthouse/core/api/dashboard'
import { createHandlers } from '@unlighthouse/core/api/handlers'
import { createHttpRouter } from '@unlighthouse/core/api/http'
import { defineEventHandler, getHeader, getQuery, getRequestIP, H3, sendRedirect, serveStatic, setResponseHeader, setResponseStatus, withBase } from 'h3'
import launch from 'launch-editor'
import { joinURL } from 'ufo'
import {
  checkApiOrigin,
  checkBearerAuth,
  isExposedHost,
  normaliseApiPrefix,
  normaliseOrigin,
  parseBearerHeader,
  resolveClientIp,
  resolveCorsConfig,
  resolveLaunchPath,
  resolveStaticClientPath,
} from './server-guards'

async function statFileOrNull(path: string, logger?: Logger) {
  try {
    return await stat(path)
  }
  catch (err) {
    const code = err && typeof err === 'object' && 'code' in err
      ? err.code
      : undefined
    if (code !== 'ENOENT' && code !== 'ENOTDIR')
      logOperationalWarn('host.static_asset_probe_failed', err, { path }, logger)
    return null
  }
}

// MIME types for static client serving.
const mimeTypes: Record<string, string> = {
  '.js': 'application/javascript',
  '.mjs': 'application/javascript',
  '.css': 'text/css',
  '.html': 'text/html',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.ico': 'image/x-icon',
}

export function isKnownDashboardPath(path: string): boolean {
  const pathname = path.split('?', 1)[0] || '/'
  const normalized = pathname.length > 1
    ? pathname.replace(/\/+$/, '')
    : pathname
  if (normalized === '/' || normalized === '/agents' || normalized === '/onboarding' || normalized === '/scan/new')
    return true
  return /^\/sites\/[^/]+(?:\/compare|\/scans\/[^/]+(?:\/(?:overview|routes)|\/route(?:\/.*)?|\/packs\/[^/]+)?)?$/.test(normalized)
}

export interface MountServerDeps {
  resolvedConfig: ResolvedUserConfig
  runtimeSettings: RuntimeSettings
  env: NodeJS.ProcessEnv
  hooks: Hookable<ServerHookMap>
  ws: WS | null
  logger?: Logger
}

interface MountServerOptions {
  /** Handler context for createHttpRouter (passes core/storage/config/auditors). */
  handlerCtx: HandlerCtx
}

/**
 * Mount all HTTP surface area: command-driven /api router, dashboard router,
 * WebSocket upgrade endpoint, editor launch, typo redirect, and static SPA.
 */
export async function mountServer(deps: MountServerDeps, app: H3, opts: MountServerOptions): Promise<void> {
  const { ws, resolvedConfig, runtimeSettings, env, hooks, logger } = deps
  const log = logger?.withTag('server')

  const root = new H3()
  const apiPrefix = normaliseApiPrefix(resolvedConfig.apiPrefix)
  const apiBase = joinURL(resolvedConfig.routerPrefix, apiPrefix)

  log?.debug(`Mounting: prefix=${resolvedConfig.routerPrefix}, apiPrefix=${apiPrefix}, dashboard=${runtimeSettings.generatedClientPath}`)

  root.get('/__lighthouse/', defineEventHandler(event => sendRedirect(event, resolvedConfig.routerPrefix)))

  const apiRouter = createHttpRouter({
    handlers: createHandlers(),
    ctx: opts.handlerCtx,
    exposeInternal: resolvedConfig.debug,
    logger,
    validateOutput: resolvedConfig.debug,
  })
  log?.debug('API router created with command handlers')

  // Editor launch endpoint. Restricted to POST (prevents GET-based CSRF like
  // `<img>` or link navigation), guarded by the Origin/Host/Sec-Fetch-Site gate
  // under `/api/**`, and constrained to `resolvedConfig.root` with symlink
  // containment so a crafted `file` cannot open an arbitrary file.
  apiRouter.post('/__launch', defineEventHandler((event) => {
    const { file } = getQuery(event) as { file?: string }
    if (!file) {
      setResponseStatus(event, 400)
      return false
    }
    const resolved = resolveLaunchPath(resolvedConfig.root, file)
    if (resolved._tag === 'reject') {
      logOperationalWarn('host.launch_path_rejected', null, { file }, log)
      setResponseStatus(event, 403)
      return false
    }
    logger?.info(`Launching file in editor: ${resolved.target}`)
    launch(resolved.target)
    return true
  }))

  // WebSocket upgrade (only when ws is enabled).
  if (ws) {
    log?.debug(`WS upgrade endpoint registered at ${joinURL(apiPrefix, 'ws')}`)
    apiRouter.get('/ws', defineEventHandler((event) => {
      const request = event.runtime?.node?.req
      return request instanceof IncomingMessage
        ? ws.serve(request)
        : false
    }))
  }

  // Dashboard sub-router.
  // Host always passes a resolved HandlerCtx (not a factory); narrow here.
  const storage = opts.handlerCtx.storage
  const dashboardRouter = createDashboardApi(storage, logger)
  apiRouter.use('/dashboard/**', withBase('/dashboard', dashboardRouter.handler))

  root.use(joinURL(apiPrefix, '**'), withBase(apiPrefix, apiRouter.handler))

  // Static client with SPA fallback.
  root.get('/**', defineEventHandler(async (event) => {
    await hooks.callHook('visited-client')
    const path = event.url.pathname
    const ext = path.substring(path.lastIndexOf('.'))
    const mimeType = mimeTypes[ext]

    const resolvedStatic = resolveStaticClientPath(runtimeSettings.generatedClientPath, path)
    if (resolvedStatic._tag === 'ok') {
      const stats = await statFileOrNull(resolvedStatic.target, log)
      if (stats?.isFile()) {
        if (mimeType)
          setResponseHeader(event, 'Content-Type', mimeType)
        return serveStatic(event, {
          getContents: (id) => {
            const safe = resolveStaticClientPath(runtimeSettings.generatedClientPath, id)
            if (safe._tag === 'reject')
              throw new Error(safe.reason)
            return readFile(safe.target)
          },
          getMeta: async (id) => {
            const safe = resolveStaticClientPath(runtimeSettings.generatedClientPath, id)
            if (safe._tag === 'reject')
              return
            const s = await statFileOrNull(safe.target, log)
            if (!s?.isFile())
              return
            return { size: s.size, mtime: s.mtimeMs }
          },
        })
      }
    }
    else if (path !== '/' && !isKnownDashboardPath(path)) {
      log?.warn(`static: rejected ${path}: ${resolvedStatic.reason}`)
      setResponseStatus(event, 404)
      return 'Not Found'
    }

    // SPA fallback: 200.html if present, else index.html.
    const fallbackPath = join(runtimeSettings.generatedClientPath, '200.html')
    const indexPath = join(runtimeSettings.generatedClientPath, 'index.html')
    const htmlPath = await statFileOrNull(fallbackPath, log).then(s => s ? fallbackPath : indexPath)

    setResponseHeader(event, 'Content-Type', 'text/html')
    if (!isKnownDashboardPath(path))
      setResponseStatus(event, 404)
    return readFile(htmlPath, 'utf-8')
  }))

  // CORS. The decision tree is:
  //
  //   - UNLIGHTHOUSE_CORS_ORIGINS set → strict allowlist from the env.
  //     Hosted deploys do this to pin the dashboard origin(s).
  //
  //   - Env not set BUT UNLIGHTHOUSE_API_TOKEN is → "hosted-ish"
  //     default: localhost allowlist. The token is the auth barrier;
  //     CORS narrows the blast radius of a stolen token by limiting
  //     which page origins can exfiltrate via XHR. Operator who exposes
  //     beyond localhost should set UNLIGHTHOUSE_CORS_ORIGINS explicitly.
  //
  //   - Neither set → open (`*`). The CLI default story:  user is
  //     running unlighthouse on their machine + the Nuxt dashboard
  //     wherever (localhost, tailnet tunnel, VPN). Without a token
  //     there's nothing meaningful for CORS to protect, and a strict
  //     localhost allowlist breaks the tailnet / tunnel paths users
  //     rely on for "show this dashboard on my phone".
  const cors = resolveCorsConfig(env)
  const { allowlist: corsAllowlist, allowAny: corsAllowAny, allowedOrigins: corsAllowedOrigins } = cors
  log?.info(`cors: ${corsAllowAny
    ? 'open (*)'
    : `allowlist [${corsAllowlist.join(', ')}]`}`)

  app.use(defineEventHandler((event) => {
    const origin = getHeader(event, 'origin')
    const normalisedOrigin = normaliseOrigin(origin)
    // Echo back the requesting origin only when it's allowed. Echoing
    // `*` works for unauthenticated GETs but breaks credentialed
    // requests (browsers reject `*` with credentials) — picking the
    // single origin is broader-compatible and tighter.
    if (origin && (corsAllowAny || (normalisedOrigin !== null && corsAllowedOrigins.includes(normalisedOrigin)))) {
      setResponseHeader(event, 'Access-Control-Allow-Origin', origin)
      setResponseHeader(event, 'Vary', 'Origin')
    }
    else if (corsAllowAny && !origin) {
      // Non-browser callers (curl, server-side fetch) skip Origin
      // entirely; an Allow-Origin header is harmless and lets bare
      // tools probe the API.
      setResponseHeader(event, 'Access-Control-Allow-Origin', '*')
    }
    setResponseHeader(event, 'Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,PATCH,OPTIONS')
    setResponseHeader(event, 'Access-Control-Allow-Headers', 'Content-Type, Authorization')
    if (event.req.method === 'OPTIONS') {
      setResponseStatus(event, 204)
      return ''
    }
  }))

  // D-043: Origin/Host gate for the /api/** surface (incl. /__launch + the WS
  // upgrade at /api/ws). Rejects cross-origin browser requests (CSRF) and
  // untrusted-Host requests (DNS-rebinding) with 403, while leaving the happy
  // path intact: same-origin dashboard XHR, curl/CI (no Origin), and the
  // configured `site` origin (embedding). When the server is bound to a
  // non-loopback host the operator explicitly exposed it, so the Host check is
  // relaxed (its legitimate Host set — LAN IP / tunnel name — can't be
  // enumerated) and the token becomes the barrier.
  const siteOrigin = normaliseOrigin(typeof resolvedConfig.site === 'string'
    ? resolvedConfig.site
    : null)
  const serverHostname = typeof resolvedConfig.server?.hostname === 'string'
    ? resolvedConfig.server.hostname
    : undefined
  const exposed = isExposedHost(serverHostname)
  if (exposed)
    log?.warn('network: bound to a non-loopback host; DNS-rebinding Host check relaxed. Set UNLIGHTHOUSE_API_TOKEN to gate the exposed surface.')

  // Trust loopback-served page Origins only in the default local posture. A
  // pinned CORS allowlist or a configured token signals a locked-down
  // deployment where an arbitrary local page must not pass the origin gate.
  const trustLoopbackOrigin = !env.UNLIGHTHOUSE_CORS_ORIGINS && !env.UNLIGHTHOUSE_API_TOKEN
  app.use(createApiOriginGate({
    apiBase,
    siteOrigin,
    allowedOrigins: corsAllowedOrigins,
    exposed,
    trustLoopbackOrigin,
    logger: log,
  }))

  // Bearer-token auth for the /api/* surface. Engaged only when
  // UNLIGHTHOUSE_API_TOKEN is set so the CLI default (no token) stays
  // unbroken. UI/static assets remain unauthenticated — the dashboard
  // SPA is supposed to be loadable so it can prompt the user for the
  // token (UI-level auth gate is a separate concern). Specific paths
  // bypass even when auth is configured:
  //
  //   - OPTIONS preflight: needs to succeed so CORS works at all.
  //   - /health and /ready: monitoring endpoints; leaking the token to
  //     a healthcheck poller would be a footgun.
  //   - Connections from 127.0.0.1 / ::1 when UNLIGHTHOUSE_LOCAL_BYPASS=1
  //     (and trust-proxy is off) so an operator can shell in and curl
  //     without exporting the token into every shell.
  const apiToken = env.UNLIGHTHOUSE_API_TOKEN
  const localBypass = env.UNLIGHTHOUSE_LOCAL_BYPASS === '1'
  // Trust-proxy turns on X-Forwarded-For awareness for downstream client
  // identity (rate-limit bucketing). Only enable when the app sits behind a
  // reverse proxy you control.
  const trustProxy = env.UNLIGHTHOUSE_TRUST_PROXY === '1'
  const effectiveLocalBypass = localBypass && !trustProxy
  if (trustProxy && localBypass) {
    // Behind a reverse proxy, socket.remoteAddress is the proxy's IP (often
    // 127.0.0.1) and X-Forwarded-For must never authorize loopback bypass.
    logger?.warn?.('[auth] UNLIGHTHOUSE_TRUST_PROXY=1 + UNLIGHTHOUSE_LOCAL_BYPASS=1 is unsafe; disabling localBypass.')
  }
  if (trustProxy)
    log?.info(`network: trust-proxy enabled (right-most X-Forwarded-For honoured)`)

  if (apiToken) {
    if (apiToken.length < 16) {
      // Don't refuse to start — operator may be experimenting — but log
      // loudly so a weak token isn't accidentally shipped to prod.
      logger?.warn?.('[auth] UNLIGHTHOUSE_API_TOKEN is shorter than 16 chars; use a high-entropy token (e.g. openssl rand -hex 32).')
    }
    if (corsAllowAny) {
      // `*` CORS while auth is enforced means a successful XSS on a
      // user's open browser tab could read responses — the token is the
      // only barrier and we'd hand over the egress. Loud warn, don't
      // refuse to start.
      logger?.warn?.('[cors] UNLIGHTHOUSE_CORS_ORIGINS=* while UNLIGHTHOUSE_API_TOKEN is set. Pin specific origins instead.')
    }
    log?.info(`auth: Bearer-token gate enabled on ${apiBase}/* (local-bypass=${effectiveLocalBypass})`)
    // Run Bearer auth BEFORE the rate limiter so unauthenticated callers
    // cannot allocate rate-limit buckets with arbitrary tokens.
    app.use(createBearerAuthGate({
      apiToken,
      apiBase,
      localBypass: effectiveLocalBypass,
      trustProxy,
    }))
  }

  // Rate limit on the /api/* surface. 0 disables; default 600 req/min
  // per bucket keeps interactive tab navigation happy while blocking
  // abusive loops. In-memory token bucket — single-process
  // only, so behind a horizontal-scale deployment you'd want to swap
  // this for redis-backed; document.
  const rateLimitRpm = Number.parseInt(env.UNLIGHTHOUSE_RATE_LIMIT ?? '600', 10)
  if (rateLimitRpm > 0) {
    log?.info(`rate-limit: ${rateLimitRpm} req/min per bucket (token+IP fallback)`)
    app.use(createRateLimitGate({
      rateLimitRpm,
      apiBase,
      trustProxy,
      hasApiToken: Boolean(apiToken),
    }))
  }

  const { routerPrefix } = resolvedConfig
  if (routerPrefix === '/')
    app.use(root)
  else
    app.use(joinURL(routerPrefix, '**'), withBase(routerPrefix, root.handler))
}

// Extracted out of mountServer so it can be tested without spinning up
// the full host stack (which needs storage + chrome + a real listener).
// All decisions land in pure functions:
//   - parseBearer(): header extraction
//   - getClientIp(): trust-proxy aware client identity
//   - isLoopback(): bypass classification
// Returns an h3 event handler that 401s when the request hits the API
// surface without a valid token. Pass-through (return undefined) on
// everything that should bypass auth.
// D-043: Origin/Host gate for the /api/** surface. Extracted so it can be
// unit-tested via toWebHandler without booting the full host. All decision
// logic lives in the pure `checkApiOrigin` (server-guards.ts); this wraps it in
// an h3 handler that 403s cross-origin / untrusted-Host requests and passes
// everything else through. Guards /__launch and the WS upgrade too (both under
// the /api base).
export interface ApiOriginGateOptions {
  /** joinURL(routerPrefix, apiPrefix), e.g. `/api`. */
  apiBase: string
  /** Configured site origin (allowed for embedding), or null. */
  siteOrigin: string | null
  /** Explicitly allowlisted browser origins (normalized, excluding `*`). */
  allowedOrigins?: readonly string[]
  /** Server bound to a non-loopback host (Host check relaxed). */
  exposed: boolean
  /** Trust loopback-served page Origins (default local posture only). */
  trustLoopbackOrigin: boolean
  logger?: Logger
}

export function createApiOriginGate(opts: ApiOriginGateOptions) {
  const apiPathPrefix = opts.apiBase.endsWith('/')
    ? opts.apiBase
    : `${opts.apiBase}/`

  return defineEventHandler((event) => {
    const path = event.url.pathname
    if (!path.startsWith(apiPathPrefix) && path !== opts.apiBase)
      return
    if (event.req.method === 'OPTIONS')
      return
    const decision = checkApiOrigin({
      host: getHeader(event, 'host') ?? null,
      origin: getHeader(event, 'origin') ?? null,
      referer: getHeader(event, 'referer') ?? null,
      secFetchSite: getHeader(event, 'sec-fetch-site') ?? null,
      siteOrigin: opts.siteOrigin,
      allowedOrigins: opts.allowedOrigins,
      exposed: opts.exposed,
      trustLoopbackOrigin: opts.trustLoopbackOrigin,
    })
    if (decision._tag === 'reject') {
      opts.logger?.warn(`origin: rejected ${path}: ${decision.reason}`)
      setResponseStatus(event, 403)
      setResponseHeader(event, 'Content-Type', 'application/json')
      return { error: 'forbidden', message: 'Cross-origin or untrusted-host request rejected.' }
    }
  })
}

export interface RateLimitGateOptions {
  rateLimitRpm: number
  apiBase: string
  trustProxy: boolean
  /** True only when createBearerAuthGate runs ahead of this middleware. */
  hasApiToken: boolean
  /** Maximum tracked buckets before evicting stale / oldest entries. */
  maxBuckets?: number
  /** Optional observer for tests. */
  onBucketInsert?: (key: string) => void
}

const DEFAULT_MAX_RATE_LIMIT_BUCKETS = 10_000
const RATE_LIMIT_STALE_MS = 60_000

export function createRateLimitGate(opts: RateLimitGateOptions) {
  const buckets = new Map<string, { tokens: number, last: number }>()
  const refillPerMs = opts.rateLimitRpm / 60_000
  const capacity = opts.rateLimitRpm
  const maxBuckets = opts.maxBuckets ?? DEFAULT_MAX_RATE_LIMIT_BUCKETS
  const apiPathPrefix = opts.apiBase.endsWith('/')
    ? opts.apiBase
    : `${opts.apiBase}/`

  return defineEventHandler((event) => {
    const path = event.url.pathname
    if (event.req.method === 'OPTIONS')
      return
    if (!path.startsWith(apiPathPrefix))
      return
    const sub = path.slice(apiPathPrefix.length)
    if (sub === 'health' || sub === 'ready')
      return

    // Only key on Bearer tokens when auth middleware verified them ahead of
    // this handler; hash the token so raw secrets never live in bucket keys.
    // Without auth, bucket strictly by client IP so rotating fake Authorization
    // headers cannot bypass rate limiting or grow the map.
    const got = opts.hasApiToken
      ? parseBearer(event)
      : null
    const ip = getClientIp(event, opts.trustProxy)
    const key = got
      ? `t:${createHash('sha256').update(got).digest('hex').slice(0, 16)}`
      : `i:${ip ?? 'unknown'}`

    const now = Date.now()
    let b = buckets.get(key)
    if (!b) {
      if (buckets.size >= maxBuckets) {
        for (const [existingKey, existing] of buckets) {
          if (now - existing.last >= RATE_LIMIT_STALE_MS)
            buckets.delete(existingKey)
          if (buckets.size < maxBuckets)
            break
        }
        if (buckets.size >= maxBuckets) {
          const oldest = buckets.keys().next().value
          if (oldest !== undefined)
            buckets.delete(oldest)
        }
      }
      b = { tokens: capacity, last: now }
      buckets.set(key, b)
      opts.onBucketInsert?.(key)
    }

    const elapsed = now - b.last
    b.tokens = Math.min(capacity, b.tokens + elapsed * refillPerMs)
    b.last = now
    if (b.tokens < 1) {
      const retryMs = Math.ceil((1 - b.tokens) / refillPerMs)
      const retrySec = Math.ceil(retryMs / 1000)
      setResponseStatus(event, 429)
      setResponseHeader(event, 'Retry-After', String(retrySec))
      setResponseHeader(event, 'X-RateLimit-Limit', String(opts.rateLimitRpm))
      setResponseHeader(event, 'X-RateLimit-Remaining', '0')
      return { error: 'rate_limited', message: `Try again in ${retrySec}s.` }
    }
    b.tokens -= 1
    setResponseHeader(event, 'X-RateLimit-Limit', String(opts.rateLimitRpm))
    setResponseHeader(event, 'X-RateLimit-Remaining', String(Math.floor(b.tokens)))
  })
}

export interface BearerAuthGateOptions {
  apiToken: string
  apiBase: string
  localBypass: boolean
  trustProxy: boolean
}

export function createBearerAuthGate(opts: BearerAuthGateOptions) {
  // Anchored with trailing slash so a `/apidocs` request doesn't
  // accidentally match a `/api` prefix.
  const apiPathPrefix = opts.apiBase.endsWith('/')
    ? opts.apiBase
    : `${opts.apiBase}/`
  const effectiveLocalBypass = opts.localBypass && !opts.trustProxy

  return defineEventHandler((event) => {
    const path = event.url.pathname
    if (!path.startsWith(apiPathPrefix))
      return
    if (event.req.method === 'OPTIONS')
      return
    const sub = path.slice(apiPathPrefix.length)
    if (sub === 'health' || sub === 'ready' || sub === 'favicon')
      return

    const decision = checkBearerAuth({
      authorization: getHeader(event, 'authorization'),
      apiToken: opts.apiToken,
      clientIp: getClientIp(event, opts.trustProxy),
      localBypass: effectiveLocalBypass,
    })
    if (decision._tag === 'allow')
      return

    setResponseStatus(event, 401)
    setResponseHeader(event, 'WWW-Authenticate', 'Bearer realm="unlighthouse"')
    return { error: 'unauthorized', message: 'Bearer token required.' }
  })
}

function parseBearer(event: H3Event): string | null {
  return parseBearerHeader(getHeader(event, 'authorization'))
}

// Resolve the client IP for auth-bypass and rate-limiting bucketing.
// When trustProxy is on, prefer the right-most X-Forwarded-For entry
// (the hop appended by the trusted reverse proxy). Otherwise use the socket
// peer directly so a misconfigured deploy can't spoof identity via headers.
export function getClientIp(event: H3Event, trustProxy: boolean): string | null {
  return resolveClientIp({
    xForwardedFor: getHeader(event, 'x-forwarded-for'),
    remoteAddress: getRequestIP(event, { xForwardedFor: false }) ?? null,
    trustProxy,
  })
}
