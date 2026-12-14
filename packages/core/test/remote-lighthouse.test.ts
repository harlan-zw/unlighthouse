import type { AddressInfo } from 'node:net'
import { createServer } from 'node:http'
import { createRemoteLighthouseAuditor, redactUrlCredentials } from '@unlighthouse/core/auditors/remote-lighthouse'
import { describe, expect, it } from 'vitest'

async function withServer(
  handler: Parameters<typeof createServer>[0],
  run: (origin: string) => Promise<void>,
) {
  const server = createServer(handler)
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  try {
    const port = (server.address() as AddressInfo).port
    await run(`http://127.0.0.1:${port}`)
  }
  finally {
    await new Promise<void>((resolve, reject) => {
      server.close(err => (err
        ? reject(err)
        : resolve()))
    })
  }
}

describe('remote-lighthouse auditor', () => {
  it('redacts query credentials and URL userinfo from strings', () => {
    const input = 'Request failed: https://alice:s3cr3t@remote.example/performance?token=tok123&api_key=key456&apikey=key789&access_token=acc000&auth=au111&secret=sec222&key=k333&region=us'
    const redacted = redactUrlCredentials(input, ['tok123'])
    expect(redacted).not.toContain('alice')
    expect(redacted).not.toContain('s3cr3t')
    expect(redacted).not.toContain('tok123')
    expect(redacted).not.toContain('key456')
    expect(redacted).not.toContain('key789')
    expect(redacted).not.toContain('acc000')
    expect(redacted).not.toContain('au111')
    expect(redacted).not.toContain('sec222')
    expect(redacted).not.toContain('k333')
    expect(redacted).toContain('region=us')
    expect(redacted).toContain('token=[REDACTED]')
  })

  it('redacts token and endpoint query credentials from defaultTransport errors', async () => {
    const token = 'super-secret-browserless-token-98765'
    const apiKey = 'endpoint-api-key-54321'

    await withServer((_req, res) => {
      res.statusCode = 502
      res.setHeader('content-type', 'text/plain')
      res.end('Upstream failure')
    }, async (origin) => {
      const auditor = createRemoteLighthouseAuditor({
        endpoint: `${origin}/performance?api_key=${apiKey}&region=eu`,
        token,
      })

      let caught: unknown
      try {
        await auditor.audit('https://example.com')
      }
      catch (err) {
        caught = err
      }

      expect(caught).toBeInstanceOf(Error)
      const err = caught as Error & { request?: unknown, response?: unknown, statusCode?: number }
      expect(err.message).not.toContain(token)
      expect(err.message).not.toContain(apiKey)
      expect(err.stack ?? '').not.toContain(token)
      expect(err.stack ?? '').not.toContain(apiKey)
      expect(JSON.stringify(err)).not.toContain(token)
      expect(JSON.stringify(err)).not.toContain(apiKey)
      expect(err.request).toBeUndefined()
      expect(err.statusCode).toBe(502)
      expect(err.message).toContain('[REDACTED]')
    })
  })

  it('forwards device and lighthouseFlags in defaultTransport while keeping Browserless payload shape', async () => {
    let requestBody: Record<string, unknown> | undefined

    await withServer((req, res) => {
      let raw = ''
      req.setEncoding('utf8')
      req.on('data', chunk => raw += chunk)
      req.on('end', () => {
        requestBody = JSON.parse(raw) as Record<string, unknown>
        res.setHeader('content-type', 'application/json')
        res.end(JSON.stringify({
          lighthouseVersion: '13.0.0',
          categories: {
            performance: {
              id: 'performance',
              title: 'Performance',
              score: 0.95,
              auditRefs: [],
            },
          },
          audits: {},
        }))
      })
    }, async (origin) => {
      const auditor = createRemoteLighthouseAuditor({
        endpoint: `${origin}/performance`,
        token: 'secret',
      })

      await auditor.audit('https://example.com', undefined, {
        device: 'desktop',
        lighthouseConfig: {
          settings: { throttlingMethod: 'provided' },
        },
        lighthouseFlags: {
          onlyCategories: ['performance', 'seo'],
          locale: 'en-AU',
        },
      })

      expect(Object.keys(requestBody ?? {}).sort()).toEqual(['config', 'url'])
      expect(requestBody?.url).toBe('https://example.com')
      const config = requestBody?.config as { extends?: string, settings?: Record<string, unknown> }
      expect(config.extends).toBe('lighthouse:default')
      expect(config.settings).toMatchObject({
        formFactor: 'desktop',
        throttlingMethod: 'provided',
        onlyCategories: ['performance', 'seo'],
        locale: 'en-AU',
      })
      expect(config.settings?.screenEmulation).toMatchObject({ mobile: false })
    })
  })
})
