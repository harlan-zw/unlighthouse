const LOCAL_AUTHORITY = /^(?:(?:[a-z\d-]+\.)*localhost|127(?:\.\d{1,3}){3}|0\.0\.0\.0|\[::1\])(?::\d+)?(?:[/?#]|$)/i

/** Normalize the scheme-optional URL accepted by dashboard forms. */
export function normalizeSiteUrl(value: string): string | null {
  const input = value.trim()
  if (!input)
    return null
  if (/^[a-z][a-z\d+.-]*:\/\//i.test(input) && !/^https?:\/\//i.test(input))
    return null
  const candidate = /^https?:\/\//i.test(input)
    ? input
    : `${LOCAL_AUTHORITY.test(input)
      ? 'http'
      : 'https'}://${input}`
  // URL parsing is not consistent across our runtimes here: Chromium
  // percent-encodes spaces in a hostname while Node rejects them, and both
  // silently strip tabs/newlines from an authority. Reject raw whitespace in
  // the authority up front so form validation never forwards a malformed host
  // to scan.start. Whitespace in a path remains valid and is URL-encoded.
  const authority = candidate.match(/^https?:\/\/([^/?#]*)/i)?.[1]
  if (!authority || /\s/.test(authority))
    return null
  try {
    const url = new URL(candidate)
    if ((url.protocol !== 'http:' && url.protocol !== 'https:') || !url.hostname)
      return null
    return url.toString()
  }
  catch (_err) {
    return null
  }
}

/**
 * Format a URL or domain for display.
 *
 * Strips leading `sc-domain:`, any `scheme://` protocol, and trailing slashes on
 * origin-only strings while preserving `www.`, ports, paths, queries, and hashes.
 */
export function formatDisplayUrl(input: string | null | undefined): string {
  const trimmed = input?.trim()
  if (!trimmed)
    return ''
  const withoutScheme = trimmed
    .replace(/^sc-domain:/i, '')
    .replace(/^[a-z][a-z\d+.-]*:\/\//i, '')
  return withoutScheme.replace(/^([^/?#]+)\/+$/, '$1')
}
