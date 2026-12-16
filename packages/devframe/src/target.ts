// Which URLs the devtool may audit. An audit makes the dev server fetch the URL
// and may start Chrome on it, and agents can call it too, so the devtool only
// audits loopback hosts, the dev server's own addresses, and the `site` option.

import type { PageAudit } from './shared/protocol'

export type ResolvedTarget = { _tag: 'Ok', url: URL } | Exclude<PageAudit, { _tag: 'Ok' }>

export interface TargetPolicy {
  /** The origin a bare path resolves against. */
  origin: () => string | null
  /** Origins allowed besides loopback hosts. */
  allowedOrigins: () => readonly string[]
}

function isLoopback(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, '').toLowerCase()
  return host === 'localhost'
    || host.endsWith('.localhost')
    || host === '::1'
    || /^127(?:\.\d{1,3}){3}$/.test(host)
}

export function resolveTarget(page: string, policy: TargetPolicy): ResolvedTarget {
  const text = page.trim()
  if (!text)
    return { _tag: 'InvalidPage', page }
  let url: URL | null
  if (/^[\w.-]+:\d+(?:[/?#]|$)/.test(text)) {
    // `localhost:5173/about`: a host and port without a scheme.
    url = URL.parse(`http://${text}`)
  }
  else if (/^[a-z][a-z\d+.-]*:/i.test(text)) {
    url = URL.parse(text)
  }
  else {
    // A path. `about`, `/about`, and `//about` all mean `/about` on the dev server.
    const origin = policy.origin()
    if (!origin)
      return { _tag: 'OriginUnknown', page }
    url = URL.parse(`/${text.replace(/^\/+/, '')}`, origin)
  }
  if (!url || (url.protocol !== 'http:' && url.protocol !== 'https:'))
    return { _tag: 'InvalidPage', page }
  url.hash = ''
  const allowed = policy.allowedOrigins()
  if (!isLoopback(url.hostname) && !allowed.includes(url.origin)) {
    return {
      _tag: 'OriginNotAllowed',
      origin: url.origin,
      allowed: [...allowed],
    }
  }
  return { _tag: 'Ok', url }
}

/** `example.com` and `https://example.com/blog` are both `https://example.com`. */
export function originOf(value: string): string | null {
  const text = value.trim()
  const url = URL.parse(/^[a-z][a-z\d+.-]*:\/\//i.test(text)
    ? text
    : `https://${text}`)
  return url && (url.protocol === 'http:' || url.protocol === 'https:')
    ? url.origin
    : null
}
