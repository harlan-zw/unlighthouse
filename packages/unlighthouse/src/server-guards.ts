// D-043 — local API hardening. Pure, side-effect-free request-guard helpers so
// the CSRF / DNS-rebinding / path-traversal decisions can be unit-tested without
// booting the h3 host (Chrome + storage + a real listener). server.ts wires the
// h3 middleware; every decision lands here as data-in / data-out.

import { Buffer } from 'node:buffer'
import { timingSafeEqual } from 'node:crypto'
import { lstatSync, realpathSync } from 'node:fs'
import { basename, dirname, isAbsolute, relative, resolve, sep } from 'node:path'

// ── Host / origin classification ────────────────────────────────────────────

/** Strip surrounding `[]` from a bracketed IPv6 host (`[::1]` → `::1`). */
function stripBrackets(host: string): string {
  return host.startsWith('[') && host.includes(']')
    ? host.slice(1, host.indexOf(']'))
    : host
}

/** Drop the `:port` suffix from a `host[:port]` header value. IPv6-aware. */
export function hostnameOf(hostHeader: string): string {
  const h = hostHeader.trim()
  if (h.startsWith('[')) {
    // `[::1]:5678` → `::1`
    const end = h.indexOf(']')
    return end === -1
      ? stripBrackets(h)
      : h.slice(1, end)
  }
  // `localhost:5678` → `localhost`; a bare IPv6 (`::1`, `2001:db8::1`) has
  // multiple colons and no port suffix.
  const colon = h.lastIndexOf(':')
  if (colon !== -1 && h.indexOf(':') === colon)
    return h.slice(0, colon)
  return h
}

/**
 * True for a dotted-quad IPv4 literal in 127.0.0.0/8. NOT a hostname that
 *  merely starts with `127.` — `127.example.com` is a registrable domain an
 *  attacker controls, and this gate reads an attacker-supplied Origin.
 */
function isLoopbackIpv4(s: string): boolean {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s)
  if (!m)
    return false
  const octets = m.slice(1, 5).map(Number)
  return octets[0] === 127 && octets.every(o => o <= 255)
}

/** True for loopback hostnames (`localhost`, `127.0.0.0/8`, `::1`). */
export function isLoopbackHostname(host: string | null | undefined): boolean {
  if (!host)
    return false
  const s = stripBrackets(host).toLowerCase()
  return s === 'localhost'
    || s === '::1'
    || s === '::ffff:127.0.0.1'
    || isLoopbackIpv4(s)
}

/**
 * True when the resolved bind host is an explicit exposure (non-loopback).
 * Loopback and an unset host (listhen defaults to `localhost`) are NOT exposed;
 * `0.0.0.0`, `::`, a LAN IP, or a public hostname are.
 */
export function isExposedHost(hostname: string | null | undefined): boolean {
  if (!hostname)
    return false
  return !isLoopbackHostname(hostname)
}

/** `new URL(x).origin`, or null when the value is missing / unparseable. */
export function normaliseOrigin(value: string | null | undefined): string | null {
  if (!value)
    return null
  try {
    return new URL(value).origin
  }
  catch {
    return null
  }
}

/** `new URL(x).host` (`hostname:port`), or null when unparseable. */
function originHost(value: string): string | null {
  try {
    return new URL(value).host
  }
  catch {
    return null
  }
}

/** Normalize `apiPrefix` to always have a leading `/`, no trailing `/`, defaulting to `/api`. */
export function normaliseApiPrefix(apiPrefix?: string | null): string {
  const trimmed = (apiPrefix ?? '').trim().replace(/^\/+|\/+$/g, '')
  return trimmed
    ? `/${trimmed}`
    : '/api'
}

export interface ResolvedCorsConfig {
  /** Raw allowlist entries (may include `'*'`). */
  allowlist: string[]
  /** True when wildcard `'*'` is permitted for CORS headers. */
  allowAny: boolean
  /** Normalized explicit origins (excluding `'*'`), safe for origin-gate checks. */
  allowedOrigins: string[]
}

/**
 * Resolve CORS allowlist and normalized explicit origins from host env.
 * Shared by HTTP (`server.ts`) and raw Node WebSocket upgrade (`host.ts`).
 */
export function resolveCorsConfig(
  env: { UNLIGHTHOUSE_CORS_ORIGINS?: string, UNLIGHTHOUSE_API_TOKEN?: string },
): ResolvedCorsConfig {
  const corsOriginsEnv = env.UNLIGHTHOUSE_CORS_ORIGINS
  const apiToken = env.UNLIGHTHOUSE_API_TOKEN
  const allowlist = corsOriginsEnv
    ? corsOriginsEnv.split(',').map(s => s.trim()).filter(Boolean)
    : apiToken
      ? ['http://localhost:3000', 'http://127.0.0.1:3000']
      : ['*']
  const allowAny = allowlist.includes('*')
  const allowedOrigins = Array.from(new Set(
    allowlist
      .filter(entry => entry !== '*')
      .map(entry => normaliseOrigin(entry))
      .filter((origin): origin is string => origin !== null),
  ))
  return { allowlist, allowAny, allowedOrigins }
}

// ── /api/** origin + host check ──────────────────────────────────────────────

export interface ApiOriginCheckInput {
  /** `Host` request header (e.g. `localhost:5678`). */
  host: string | null
  /** `Origin` request header, or null. */
  origin: string | null
  /** `Referer` request header, or null (used only when Origin is absent). */
  referer: string | null
  /** `Sec-Fetch-Site` request header, or null/undefined. */
  secFetchSite?: string | null
  /** Configured `site` origin (e.g. `https://example.com`), or null. */
  siteOrigin: string | null
  /** Explicitly allowlisted browser origins (normalized, excluding `*`). */
  allowedOrigins?: readonly string[]
  /** Server bound to a non-loopback host (explicit `--host` / `host` config). */
  exposed: boolean
  /**
   * Trust any loopback-served page's Origin (UI dev server on another port, a
   * 127.0.0.1 alias). True only in the default local posture (no token, no
   * pinned CORS origins). A token- or CORS-pinned deployment is "locked down"
   * and must not accept an arbitrary local page's cross-port XHR, so callers
   * set this false there and only same-origin / configured origins pass.
   */
  trustLoopbackOrigin: boolean
}

function matchConfiguredOrigin(
  candidateOrigin: string,
  siteOrigin: string | null,
  allowedOrigins?: readonly string[],
): string | null {
  if (siteOrigin != null && candidateOrigin === normaliseOrigin(siteOrigin))
    return 'configured site origin'

  if (allowedOrigins?.length) {
    for (const allowed of allowedOrigins) {
      if (allowed === '*')
        continue
      const normalised = normaliseOrigin(allowed)
      if (normalised !== null && candidateOrigin === normalised)
        return 'configured CORS origin'
    }
  }

  return null
}

export type GuardDecision
  = | { _tag: 'allow', reason: string }
    | { _tag: 'reject', reason: string }

/**
 * Decide whether an `/api/**` request may proceed.
 *
 * ALLOW:
 *   - no Origin AND no Referer (non-browser clients: curl / CI / server fetch);
 *   - same-origin (the request's Origin host matches its own Host header);
 *   - a loopback origin (a page served from the user's own machine: the UI
 *     dev server on :3000, a localhost/127.0.0.1 alias of this dashboard). A
 *     rebinding page's Origin carries the attacker's hostname, never a
 *     loopback one, and a malicious local process needs no CSRF vector;
 *   - the configured `site` origin (CORS-enabled dashboard embedding).
 * REJECT (403):
 *   - an untrusted `Host` header while bound to loopback (DNS-rebinding: the
 *     attacker's hostname resolved to 127.0.0.1, so Origin == Host would
 *     otherwise read as "same-origin"). Relaxed when the server is explicitly
 *     exposed, since its legitimate Host set (LAN IP / tunnel name) can't be
 *     enumerated;
 *   - any other cross-origin browser request.
 */
export function checkApiOrigin(input: ApiOriginCheckInput): GuardDecision {
  const { host, origin, referer, siteOrigin, exposed, trustLoopbackOrigin } = input

  // 1. Host-header validation — the real DNS-rebinding guard. A rebinding
  //    attack arrives with Host === Origin === attacker.example (both pointing
  //    at 127.0.0.1), which would sail through a naive same-origin check.
  const hostName = host
    ? hostnameOf(host)
    : null
  const hostTrusted = exposed || isLoopbackHostname(hostName)
  if (!hostTrusted)
    return { _tag: 'reject', reason: `untrusted Host header: ${host ?? '(none)'}` }

  // 2. Origin/Referer + Fetch Metadata validation — the CSRF guard.
  // A present-but-opaque Origin (the literal string `null` a sandboxed iframe
  // or a file: page sends) is a browser deliberately hiding its origin, NOT a
  // non-browser client. Treat it as untrusted; only a genuinely absent Origin
  // AND Referer (without `Sec-Fetch-Site: cross-site`) is the curl/CI/server-fetch
  // case that may pass.
  if (origin != null && origin !== '' && normaliseOrigin(origin) == null)
    return { _tag: 'reject', reason: `opaque Origin: ${origin}` }

  // Modern browsers send `Sec-Fetch-Site: cross-site` even on Origin-less /
  // no-referrer cross-site GETs (`<img>`, navigation, no-cors fetch). Only allow
  // a cross-site browser request when its explicit `Origin` header matches the
  // configured site origin or an explicitly configured CORS origin.
  const fetchSite = input.secFetchSite?.trim().toLowerCase() ?? null
  if (fetchSite === 'cross-site') {
    const explicitOrigin = normaliseOrigin(origin)
    const configuredReason = explicitOrigin !== null
      ? matchConfiguredOrigin(explicitOrigin, siteOrigin, input.allowedOrigins)
      : null
    if (configuredReason)
      return { _tag: 'allow', reason: configuredReason }
    return { _tag: 'reject', reason: 'cross-site request (Sec-Fetch-Site: cross-site)' }
  }

  const requestOrigin = normaliseOrigin(origin) ?? normaliseOrigin(referer)
  if (!requestOrigin)
    return { _tag: 'allow', reason: 'no Origin/Referer (non-browser client)' }

  // Same-origin: the browser page IS this dashboard, served on this Host.
  if (host != null && originHost(requestOrigin) === host)
    return { _tag: 'allow', reason: 'same-origin' }

  // Loopback origin: a page served from this machine (UI dev server, a
  // 127.0.0.1 alias). Allowed only in the default local posture — a token- or
  // CORS-pinned deployment is locked down and must not accept an arbitrary
  // local page's cross-port XHR.
  if (trustLoopbackOrigin && isLoopbackHostname(hostnameOf(originHost(requestOrigin) ?? '')))
    return { _tag: 'allow', reason: 'loopback origin' }

  // Configured site origin or explicitly configured CORS origins.
  const configuredReason = matchConfiguredOrigin(requestOrigin, siteOrigin, input.allowedOrigins)
  if (configuredReason)
    return { _tag: 'allow', reason: configuredReason }

  return { _tag: 'reject', reason: `cross-origin request from ${requestOrigin}` }
}

export interface WsUpgradeCheckInput extends ApiOriginCheckInput {
  /** Request path (no query), e.g. `/api/ws`. */
  reqPath: string
  /** The only path the WS server accepts an upgrade on. */
  wsPath: string
}

/**
 * Decide whether a WebSocket upgrade may proceed. The handshake arrives as a
 * Node `'upgrade'` event on the raw server, bypassing the h3 pipeline and its
 * origin gate, so this applies the same D-043 protection to the WS surface:
 * the upgrade must target the WS path exactly, and its Origin/Host must pass
 * `checkApiOrigin`. Closes a cross-origin page opening the scan-event stream
 * and a rebinding Host reaching it.
 */
export function checkWsUpgrade(input: WsUpgradeCheckInput): GuardDecision {
  if (input.reqPath !== input.wsPath)
    return { _tag: 'reject', reason: `path ${input.reqPath}` }
  return checkApiOrigin(input)
}

// ── /__launch path constraint ────────────────────────────────────────────────

export type LaunchPathResult
  = | { _tag: 'ok', target: string }
    | { _tag: 'reject', reason: string }

function resolveCanonicalPath(target: string): { ok: true, path: string } | { ok: false, reason: string } {
  const abs = resolve(target)
  const trailing: string[] = []
  let current = abs
  while (true) {
    try {
      const realAncestor = realpathSync(current)
      return {
        ok: true,
        path: trailing.length > 0
          ? resolve(realAncestor, ...trailing.reverse())
          : realAncestor,
      }
    }
    catch (err) {
      const code = (err as NodeJS.ErrnoException).code
      if (code !== 'ENOENT' && code !== 'ENOTDIR')
        return { ok: false, reason: `cannot resolve path (${code ?? 'error'})` }
    }

    try {
      if (lstatSync(current).isSymbolicLink())
        return { ok: false, reason: `unresolvable symlink: ${current}` }
    }
    catch (err) {
      const code = (err as NodeJS.ErrnoException).code
      if (code !== 'ENOENT' && code !== 'ENOTDIR')
        return { ok: false, reason: `cannot stat path (${code ?? 'error'})` }
    }

    const parent = dirname(current)
    if (parent === current)
      return { ok: true, path: abs }
    trailing.push(basename(current))
    current = parent
  }
}

function checkStaticRelativeSegments(rel: string): string | null {
  const segments = rel.split(sep).filter(Boolean)
  const first = segments[0]
  if (first && BLOCKED_STATIC_ROOT_SEGMENTS.has(first.toLowerCase()))
    return `blocked storage directory: ${first}`

  for (const segment of segments) {
    if (segment.startsWith('.'))
      return `hidden segment blocked: ${segment}`
    if (BLOCKED_DB_FILE_RE.test(segment))
      return `database file blocked: ${segment}`
  }

  return null
}

/**
 * Resolve the `/__launch` `file` query param to an absolute path and assert it
 * stays inside `root`. `file` may be absolute (an editor click-through path) or
 * relative, and may carry launch-editor's trailing `:line[:column]` suffix,
 * which is stripped for the boundary check then re-appended to the launch
 * target. Anything that escapes `root` (`../../etc/passwd`, an absolute path
 * outside the project, or a symlink pointing outside `root`) is rejected.
 */
export function resolveLaunchPath(root: string, file: string): LaunchPathResult {
  // Separate a trailing `:line[:column]` so the boundary check runs on the
  // real filesystem path, not the editor position suffix.
  const m = /^(.*?)((?::\d+){0,2})$/.exec(file)
  const rawPath = m?.[1] || file
  const suffix = m?.[2] ?? ''

  const rootResolved = resolve(root)
  const candidate = isAbsolute(rawPath)
    ? resolve(rawPath)
    : resolve(rootResolved, rawPath)

  const rel = relative(rootResolved, candidate)
  const inside = rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
  if (!inside)
    return { _tag: 'reject', reason: `path escapes root: ${file}` }

  const realRoot = resolveCanonicalPath(rootResolved)
  if (!realRoot.ok)
    return { _tag: 'reject', reason: realRoot.reason }
  const realCandidate = resolveCanonicalPath(candidate)
  if (!realCandidate.ok)
    return { _tag: 'reject', reason: realCandidate.reason }

  const realRel = relative(realRoot.path, realCandidate.path)
  const realInside = realRel === '' || (!realRel.startsWith('..') && !isAbsolute(realRel))
  if (!realInside)
    return { _tag: 'reject', reason: `symlink escapes root: ${file}` }

  return { _tag: 'ok', target: realCandidate.path + suffix }
}

// ── Static client containment ────────────────────────────────────────────────

const BLOCKED_STATIC_ROOT_SEGMENTS = new Set(['blobs', '.unlighthouse-output'])
const BLOCKED_DB_FILE_RE = /^(?:db\.sqlite(?:-wal|-shm|-journal)?|.*\.(?:sqlite|sqlite3|db|db-wal|db-shm))$/i

/**
 * Resolve a static client request path inside `clientRoot` and reject any
 * traversal, symlink escape, dotfile, database file (`db.sqlite*`), or internal
 * storage directory (`blobs/`, `.unlighthouse-output/`).
 */
export function resolveStaticClientPath(clientRoot: string, reqPath: string): LaunchPathResult {
  let decoded: string
  try {
    decoded = decodeURIComponent(reqPath.split('?', 1)[0] ?? '')
  }
  catch {
    return { _tag: 'reject', reason: 'malformed URI encoding' }
  }
  if (decoded.includes('\0'))
    return { _tag: 'reject', reason: 'null byte in path' }

  const stripped = decoded.replace(/^\/+/, '')
  const rootResolved = resolve(clientRoot)
  const candidate = resolve(rootResolved, stripped)
  const rel = relative(rootResolved, candidate)
  if (!rel || rel.startsWith('..') || isAbsolute(rel))
    return { _tag: 'reject', reason: `path escapes client root: ${reqPath}` }

  const blockedLexical = checkStaticRelativeSegments(rel)
  if (blockedLexical)
    return { _tag: 'reject', reason: blockedLexical }

  const realRoot = resolveCanonicalPath(rootResolved)
  if (!realRoot.ok)
    return { _tag: 'reject', reason: realRoot.reason }
  const realCandidate = resolveCanonicalPath(candidate)
  if (!realCandidate.ok)
    return { _tag: 'reject', reason: realCandidate.reason }

  const realRel = relative(realRoot.path, realCandidate.path)
  if (!realRel || realRel.startsWith('..') || isAbsolute(realRel))
    return { _tag: 'reject', reason: `symlink escapes client root: ${reqPath}` }

  const blockedCanonical = checkStaticRelativeSegments(realRel)
  if (blockedCanonical)
    return { _tag: 'reject', reason: blockedCanonical }

  return { _tag: 'ok', target: realCandidate.path }
}

// ── Shared Bearer-token auth decision (HTTP + WS) ────────────────────────────

export interface BearerAuthCheckInput {
  authorization: string | null | undefined
  apiToken: string
  clientIp: string | null
  localBypass: boolean
}

export function parseBearerHeader(header: string | null | undefined): string | null {
  if (!header)
    return null
  const m = /^Bearer\s+(\S+)\s*$/i.exec(header)
  return m?.[1] ?? null
}

function isLoopbackIp(ip: string | null | undefined): boolean {
  if (!ip)
    return false
  const s = stripBrackets(ip.trim()).toLowerCase()
  return s === '::1'
    || s === '::ffff:127.0.0.1'
    || isLoopbackIpv4(s)
}

/**
 * Shared constant-time Bearer token check for both HTTP middleware and raw
 * Node WebSocket `upgrade` handlers.
 */
export function checkBearerAuth(input: BearerAuthCheckInput): GuardDecision {
  if (input.localBypass && isLoopbackIp(input.clientIp))
    return { _tag: 'allow', reason: 'local loopback bypass' }

  const got = parseBearerHeader(input.authorization)
  if (got) {
    const gotBuf = Buffer.from(got, 'utf8')
    const expected = Buffer.from(input.apiToken, 'utf8')
    if (gotBuf.length === expected.length && timingSafeEqual(gotBuf, expected))
      return { _tag: 'allow', reason: 'valid bearer token' }
  }

  return { _tag: 'reject', reason: 'missing or invalid bearer token' }
}

// ── Trust-proxy client IP resolution ────────────────────────────────────────

export interface ResolveClientIpInput {
  xForwardedFor: string | string[] | null | undefined
  remoteAddress: string | null | undefined
  trustProxy: boolean
}

/**
 * Resolve the client IP for rate-limiting bucketing and loopback checks.
 * When `trustProxy` is true, prefers the right-most `X-Forwarded-For` entry
 * (the hop appended by the trusted reverse proxy) rather than the spoofable
 * left-most entry supplied by the client.
 */
export function resolveClientIp(input: ResolveClientIpInput): string | null {
  const remote = input.remoteAddress?.trim() || null
  if (!input.trustProxy)
    return remote

  const raw = Array.isArray(input.xForwardedFor)
    ? input.xForwardedFor.join(',')
    : input.xForwardedFor
  if (raw) {
    const entries = raw.split(',').map(s => s.trim()).filter(Boolean)
    const rightMost = entries[entries.length - 1]
    if (rightMost)
      return rightMost
  }
  return remote
}
