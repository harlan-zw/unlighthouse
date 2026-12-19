import type { InjectionKey } from 'vue'

/** API base URL that serves `/favicon`, or `null` when the host has no API. */
export const faviconApiBaseKey: InjectionKey<string | null> = Symbol('favicon-api-base')

export function faviconProxyPath(domain: string, apiBase = '/api'): string {
  return `${apiBase}/favicon?domain=${encodeURIComponent(domain)}&fallback=blank`
}

export function faviconFallbackInitial(fallbackLabel: string, domain: string): string {
  const source = fallbackLabel.trim() || domain.replace(/^www\./, '')
  return (source[0] ?? '?').toUpperCase()
}

export function isBlankFaviconSize(width: number, height: number): boolean {
  return width === 1 && height === 1
}
