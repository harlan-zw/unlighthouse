import type { AddressInfo } from 'node:net'
import { createServer } from 'node:http'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { parsePreviewOrigin, readPreview } from '../src/html-preview.ts'

describe('preview HTML', () => {
  let origin: string
  let attempts = 0
  const requested: string[] = []
  const server = createServer((req, res) => {
    requested.push(req.url!)
    if (req.url === '/wait' && ++attempts === 1)
      return res.writeHead(503).end('Starting')
    if (req.url === '/login')
      return res.writeHead(302, { location: '/other' }).end()
    if (req.url === '/private')
      return res.writeHead(403).end()
    if (req.url === '/json')
      return res.writeHead(200, { 'Content-Type': 'application/json' }).end('{}')
    res.writeHead(200, { 'Content-Type': 'text/html; charset=UTF-8' })
    if (req.url === '/large')
      return res.end('x'.repeat(5 * 1024 * 1024))
    res.end(req.url === '/docs/'
      ? '<title>Docs</title>'
      : '<title>Ready</title>')
  })
  beforeAll(async () => {
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  })
  afterAll(() => server.close())

  it.each([
    'https://user:pass@app.example',
    'https://app.example/path',
    'https://app.example/?key=value',
    'http://app.example',
    'file:///tmp',
    'https://app.example/#token',
  ])('rejects %s', (url) => {
    expect(() => parsePreviewOrigin(url)).toThrow()
  })
  it('accepts the deployment origin from the provider', () => {
    expect(parsePreviewOrigin('https://pr-42.example.com/')).toBe('https://pr-42.example.com')
  })
  it('checks the exact path and waits through transient startup errors', async () => {
    expect(await readPreview(origin, '/docs/')).toEqual({ html: '<title>Docs</title>' })
    expect(await readPreview(origin, '/wait')).toEqual({ html: '<title>Ready</title>' })
    expect(requested).toContain('/docs/')
    expect(attempts).toBe(2)
  })
  it.each([
    '/login',
    '/private',
    '/json',
    '/large',
  ])('treats %s as unavailable without following redirects', async (path) => {
    expect(await readPreview(origin, path)).toHaveProperty('reason')
    expect(requested).not.toContain('/other')
  })
})
