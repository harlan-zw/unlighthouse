import { describe, expect, it } from 'vitest'
import {
  resolveRuntimeApiUrl,
  resolveRuntimeFaviconBase,
  resolveRuntimeWebsocketUrl,
} from '../app/composables/useRuntimeUrls'
import { faviconProxyPath } from '../layers/design-system/app/utils/favicon-fallback'

const remoteLocation = {
  host: 'audit.example.com',
  origin: 'https://audit.example.com',
  protocol: 'https:',
}

describe('dashboard runtime URLs', () => {
  it('keeps configured URLs for standalone Nuxt development', () => {
    expect(resolveRuntimeApiUrl('http://localhost:5678/api', undefined, remoteLocation))
      .toBe('http://localhost:5678/api')
    expect(resolveRuntimeWebsocketUrl('ws://localhost:5678/api/ws', undefined, remoteLocation, false))
      .toBe('ws://localhost:5678/api/ws')
  })

  it('rebases embedded host paths onto the browser origin', () => {
    const embedded = {
      apiUrl: 'http://localhost:5678/reports/api',
      websocketUrl: 'ws://localhost:5678/reports/api/ws',
    }

    expect(resolveRuntimeApiUrl('http://localhost:5678/api', embedded, remoteLocation))
      .toBe('https://audit.example.com/reports/api')
    expect(resolveRuntimeWebsocketUrl('ws://localhost:5678/api/ws', embedded, remoteLocation, false))
      .toBe('wss://audit.example.com/reports/api/ws')
  })

  it('disables live sockets for static reports', () => {
    expect(resolveRuntimeWebsocketUrl(
      'ws://localhost:5678/api/ws',
      { websocketUrl: 'ws://localhost:5678/api/ws' },
      remoteLocation,
      true,
    )).toBe('')
  })

  it('requests favicons from the mounted API path', () => {
    const base = resolveRuntimeFaviconBase(
      { apiUrl: 'http://localhost:5678/reports/api' },
      remoteLocation,
      false,
    )

    expect(faviconProxyPath('example.com:8443', base!))
      .toBe('https://audit.example.com/reports/api/favicon?domain=example.com%3A8443&fallback=blank')
  })

  it('keeps the same-origin favicon proxy without an embedded API URL', () => {
    expect(resolveRuntimeFaviconBase(undefined, remoteLocation, false)).toBe('/api')
  })

  it('has no favicon API in static reports', () => {
    expect(resolveRuntimeFaviconBase(
      { apiUrl: 'http://localhost:5678/api' },
      remoteLocation,
      true,
    )).toBeNull()
  })

  it('falls back to configured URLs when embedded data is malformed', () => {
    expect(resolveRuntimeApiUrl(
      'https://api.example.com/v1',
      { apiUrl: 'http://[' },
      remoteLocation,
    )).toBe('https://api.example.com/v1')
  })
})
