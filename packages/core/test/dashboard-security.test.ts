import type { ExtractedMetrics } from '@unlighthouse/contracts/types/atoms'
import { gzipSync } from 'node:zlib'
import { createDashboardApi } from '@unlighthouse/core/api/dashboard'
import { memoryStorage } from '@unlighthouse/core/storage/memory'
import { createApp, toWebHandler } from 'h3'
import { describe, expect, it } from 'vitest'
import { testScanId, testUrl } from '../../../test/helpers/contracts'

const SCAN_ID = testScanId('dashboard-security')

function makeMetric(path = '/home'): ExtractedMetrics {
  const url = testUrl(`https://example.com${path}`)
  return {
    url,
    path,
    routeName: null,
    scorePerformance: 0.9,
    scoreAccessibility: 0.9,
    scoreSeo: 0.9,
    scoreBestPractices: 0.9,
    lcp: 1_000,
    cls: 0.01,
    inp: 100,
    fcp: 800,
    ttfb: 100,
    tbt: 50,
    si: 1_200,
    lighthouseVersion: 'test',
    capturedAt: '2026-01-01T00:00:00.000Z',
  }
}

async function seedRouteWithLhr(
  storage: ReturnType<typeof memoryStorage>,
  scanId: ReturnType<typeof testScanId>,
  lhr: Record<string, unknown>,
  path = '/home',
) {
  await storage.scans.create({
    scanId,
    site: testUrl('https://example.com'),
    mode: 'site',
    device: 'mobile',
    status: 'complete',
    startedAt: '2026-01-01T00:00:00.000Z',
    completedAt: '2026-01-01T00:05:00.000Z',
    ciBranch: null,
    ciCommit: null,
    ciCommitMessage: null,
    summary: null,
  })
  await storage.routes.putBatch(scanId, 'mobile', [
    makeMetric(path),
  ])
  const route = await storage.routes.get(scanId, testUrl(`https://example.com${path}`), 'mobile')
  const fullLhr = {
    lighthouseVersion: '13.0.0',
    requestedUrl: `https://example.com${path}`,
    finalUrl: `https://example.com${path}`,
    categories: {},
    audits: {},
    ...lhr,
  }
  await storage.blobs.put(route!.lhrBlobKey, new Uint8Array(gzipSync(JSON.stringify(fullLhr))))
  return route!
}

function createHandler(storage: ReturnType<typeof memoryStorage>) {
  const app = createApp()
  app.use(createDashboardApi(storage).handler)
  return toWebHandler(app)
}

describe('dashboard security — screenshot MIME allowlist and nosniff', () => {
  it('rejects image/svg+xml data URLs in LHR fullPageScreenshot', async () => {
    const storage = memoryStorage()
    const svgBase64 = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>').toString('base64')
    await seedRouteWithLhr(storage, SCAN_ID, {
      fullPageScreenshot: {
        screenshot: {
          data: `data:image/svg+xml;base64,${svgBase64}`,
        },
      },
    })
    const handler = createHandler(storage)
    const res = await handler(new Request(`http://localhost/screenshot/${SCAN_ID}/${encodeURIComponent('/home')}`))
    expect(res.status).toBe(415)
    expect(res.headers.get('content-type')).not.toContain('image/svg+xml')
  })

  it('rejects non-image data URLs in LHR fullPageScreenshot', async () => {
    const storage = memoryStorage()
    const htmlBase64 = Buffer.from('<script>alert(1)</script>').toString('base64')
    await seedRouteWithLhr(storage, SCAN_ID, {
      fullPageScreenshot: {
        screenshot: {
          data: `data:text/html;base64,${htmlBase64}`,
        },
      },
    })
    const handler = createHandler(storage)
    const res = await handler(new Request(`http://localhost/screenshot/${SCAN_ID}/${encodeURIComponent('/home')}`))
    expect(res.status).toBe(415)
  })

  it.each([
    ['image/png', 'iVBORw0KGgo='],
    ['image/webp', 'UklGRg=='],
    ['image/jpeg', '/9j/4AAQ'],
  ])('allows %s data URLs and sets X-Content-Type-Options: nosniff', async (mime, payload) => {
    const storage = memoryStorage()
    await seedRouteWithLhr(storage, SCAN_ID, {
      fullPageScreenshot: {
        screenshot: {
          data: `data:${mime};base64,${payload}`,
        },
      },
    })
    const handler = createHandler(storage)
    const res = await handler(new Request(`http://localhost/screenshot/${SCAN_ID}/${encodeURIComponent('/home')}`))
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe(mime)
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
  })

  it('sets X-Content-Type-Options: nosniff on dedicated screenshot blobs', async () => {
    const storage = memoryStorage()
    const route = await seedRouteWithLhr(storage, SCAN_ID, {})
    const screenshotKey = route.lhrBlobKey.replace(/([/:])lhr\1/, '$1screenshots$1').replace(/\.json\.gz$/, '.webp')
    await storage.blobs.put(screenshotKey, new Uint8Array([0x52, 0x49, 0x46, 0x46]))

    const handler = createHandler(storage)
    const res = await handler(new Request(`http://localhost/screenshot/${SCAN_ID}/${encodeURIComponent('/home')}`))
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/webp')
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
  })
})

describe('dashboard security — Content-Disposition scanId sanitization', () => {
  it('sanitizes header-injection and path chars in export and LHR Content-Disposition headers', async () => {
    const storage = memoryStorage()
    const maliciousScanId = testScanId('scan;filename=pwned.exe,bad@id')
    await seedRouteWithLhr(storage, maliciousScanId, { lighthouseVersion: '13.0.0' })
    const handler = createHandler(storage)

    const jsonRes = await handler(new Request(`http://localhost/export/${maliciousScanId}`))
    expect(jsonRes.status).toBe(200)
    const jsonDisposition = jsonRes.headers.get('content-disposition') ?? ''
    expect(jsonDisposition).toBe('attachment; filename="scan_filename_pwned.exe_bad_id-export.json"')
    expect(jsonDisposition).not.toMatch(/[\r\n]/)

    const csvRes = await handler(new Request(`http://localhost/export/${maliciousScanId}?format=csv`))
    expect(csvRes.status).toBe(200)
    const csvDisposition = csvRes.headers.get('content-disposition') ?? ''
    expect(csvDisposition).toBe('attachment; filename="scan_filename_pwned.exe_bad_id-export.csv"')

    const lhrRes = await handler(new Request(`http://localhost/lhr/${maliciousScanId}/${encodeURIComponent('/home')}`))
    expect(lhrRes.status).toBe(200)
    const lhrDisposition = lhrRes.headers.get('content-disposition') ?? ''
    expect(lhrDisposition).toBe('attachment; filename="scan_filename_pwned.exe_bad_id-mobile-home.lhr.json"')
  })

  it('sanitizes percent-encoded quotes and newlines in Content-Disposition headers', async () => {
    const storage = memoryStorage()
    const maliciousParam = testScanId('scan%22evil%0D%0A;filename=pwned.exe')
    await seedRouteWithLhr(storage, maliciousParam, { lighthouseVersion: '13.0.0' })
    const handler = createHandler(storage)

    const jsonRes = await handler(new Request(`http://localhost/export/${maliciousParam}`))
    expect(jsonRes.status).toBe(200)
    const disposition = jsonRes.headers.get('content-disposition') ?? ''
    expect(disposition).toBe('attachment; filename="scan_22evil_0D_0A_filename_pwned.exe-export.json"')
  })
})
