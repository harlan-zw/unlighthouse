import type { BrowserLayerAdapter } from 'riplh'
import { createRiplhAuditor } from '@unlighthouse/core/auditors/riplh'
import { expect, it } from 'vitest'
import { createEdgeRiplhAuditor } from '../src/auditors/riplh'

it.each(['Node', 'Cloudflare'])('preserves caller throttling when riplh supplies simulation settings on %s', async (runtime) => {
  const browser: BrowserLayerAdapter = {
    fingerprint: url => url,
    async run(ctx) {
      const output = ctx.audit({ url: ctx.url, html: '<title>Pricing</title>', options: ctx.options })
      // Older engines omit throttling. Newer engines report the parameters they simulated.
      output.lhr.configSettings.throttling = {
        rttMs: 123,
        throughputKbps: 1500,
        cpuSlowdownMultiplier: 4,
        requestLatencyMs: 0,
        downloadThroughputKbps: 0,
        uploadThroughputKbps: 0,
      }
      return output
    },
    applyVerdict: output => output,
    close: async () => {},
  }
  const auditor = runtime === 'Node'
    ? createRiplhAuditor({ layer: 'browser', browser })
    : createEdgeRiplhAuditor({ layer: 'browser', browserLayer: browser })
  try {
    const url = 'https://example.test/'
    const provided = await auditor.audit(url, undefined, {
      device: 'mobile',
      lighthouseFlags: { throttlingMethod: 'provided' },
    })
    expect(provided.configSettings).toMatchObject({
      throttlingMethod: 'provided',
      throttling: { rttMs: 0, throughputKbps: 0, cpuSlowdownMultiplier: 1 },
    })

    const simulated = await auditor.audit(url, undefined, {
      device: 'mobile',
      lighthouseFlags: {
        throttling: { cpuSlowdownMultiplier: 2 },
      },
    })
    expect(simulated.configSettings).toMatchObject({
      throttlingMethod: 'simulate',
      throttling: { rttMs: 123, throughputKbps: 1500, cpuSlowdownMultiplier: 2 },
    })
  }
  finally {
    await auditor.close?.()
  }
})
