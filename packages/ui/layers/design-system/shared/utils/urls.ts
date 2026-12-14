export function getLastPathSegment(path: string) {
  const segments = path.split('/')
  return segments.slice(-1).join('/')
}

export function getPathSegments(path: string, size: number): string {
  const segments = path.split('/')

  if (segments.length <= size)
    return path

  return segments.slice(0, size + 1).join('/')
}

/**
 * Strip a URL down to a human-readable label: drop the protocol, a leading
 * `www.`, the `sc-domain:` prefix, and any trailing slash. Bare domains and
 * paths pass through cleaned.
 */
export function prettifyUrl(input: string | null | undefined): string {
  if (!input)
    return ''
  return input
    .trim()
    .replace(/^sc-domain:/i, '')
    .replace(/^[a-z][\w+.-]*:\/\//i, '')
    .replace(/^www\./i, '')
    .replace(/\/+$/, '')
}

/**
 * Best-effort hostname extraction for favicon lookups. Falls back to the
 * cleaned input when it isn't a parseable absolute URL.
 */
export function urlHostname(input: string | null | undefined): string {
  if (!input)
    return ''
  const cleaned = input.trim().replace(/^sc-domain:/i, '')
  const withProto = /^[a-z][\w+.-]*:\/\//i.test(cleaned)
    ? cleaned
    : `https://${cleaned}`
  try {
    return new URL(withProto).hostname.replace(/^www\./i, '')
  }
  catch {
    return prettifyUrl(cleaned).split('/')[0] ?? ''
  }
}

/**
 * The URL itself when it is an absolute `http:` or `https:` URL, else
 * `undefined`. Every `href` built from stored or caller data goes through
 * this: a `javascript:` value in an anchor runs script on click, and the
 * `scheme://` shape test it replaces let `javascript://%0A…` through.
 */
export function safeHttpHref(input: string | null | undefined): string | undefined {
  if (!input)
    return undefined
  try {
    return /^https?:$/.test(new URL(input).protocol)
      ? input
      : undefined
  }
  catch {
    // Not an absolute URL, so there is nothing safe to link to.
    return undefined
  }
}

/**
 * Split a path label into the leading directories and the last segment. Page rows in a column share a long prefix, so an end-ellipsis cuts
 * away the only differentiating part and renders whole columns of identical
 * strings. Rendering the lead in a shrinking `truncate` box next to a tail that
 * does not shrink puts the ellipsis in the middle at any column width, so no
 * character budget has to be guessed per surface.
 */
export function splitPageLabelTail(value: string): { lead: string, tail: string } {
  // A trailing slash belongs to the last segment, so `/docs/sitemap/` keeps
  // `sitemap/` whole instead of truncating the whole path from the end.
  const idx = value.replace(/\/+$/, '').lastIndexOf('/')
  if (idx < 0)
    return { lead: '', tail: value }
  return {
    lead: value.slice(0, idx + 1),
    tail: value.slice(idx + 1),
  }
}
