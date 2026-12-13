import type { Logger, UnlighthouseOptions, UnlighthouseProvider, UnlighthouseReport } from '@unlighthouse/contracts'
import type { AuditOpts, Auditor, AuditorCapabilities, AuditorReport, Page } from '@unlighthouse/contracts/ports'
import { ofetch } from 'ofetch'
import { utf8ToBase64 } from '../util/base64'
import { extractInsights } from './extract'
import { attachExtractedRouteData } from './lighthouse-report'

export interface DataForSeoOptions {
  username?: string
  password?: string
  /** Tagged logger from `createUnlighthouseCore`; absent = silent. */
  logger?: Logger
}

const DATAFORSEO_CAPABILITIES: AuditorCapabilities = {
  reliablePerfScores: true,
  reliableFieldData: false,
  supportsThrottling: false,
  categories: [
    'performance',
    'accessibility',
    'seo',
    'best-practices',
  ],
}

function errorMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : 'Unknown error'
}

export function createDataForSeoProvider(providerOptions: DataForSeoOptions): UnlighthouseProvider {
  return async (url: string, options: UnlighthouseOptions = {}): Promise<UnlighthouseReport> => {
    const username = providerOptions.username
    const password = providerOptions.password
    const strategy = options.emulatedFormFactor === 'desktop'
      ? 'desktop'
      : 'mobile'

    if (!username || !password) {
      throw new Error('DataForSEO username and password are required.')
    }

    try {
      const response = await ofetch('https://api.dataforseo.com/v3/on_page/pagespeed/live', {
        method: 'POST',
        headers: {
          'Authorization': `Basic ${utf8ToBase64(`${username}:${password}`)}`,
          'Content-Type': 'application/json',
        },
        body: [
          {
            url,
            strategy,
          },
        ],
      })

      const task = response.tasks?.[0]

      if (!task) {
        throw new Error('Invalid response from DataForSEO')
      }

      if (task.status_code !== 20000) {
        throw new Error(`DataForSEO task failed: ${task.status_message}`)
      }

      const result = task.result?.[0]

      const lhr = result?.lighthouse_result

      if (!lhr) {
        throw new Error('DataForSEO did not return a Lighthouse result')
      }

      return {
        url: lhr.finalUrl || lhr.requestedUrl || url,
        fetchTime: lhr.fetchTime,
        insights: extractInsights(lhr),
        raw: lhr,
        artifacts: lhr.artifacts,
      }
    }
    catch (e: unknown) {
      throw new Error(`DataForSEO scan failed: ${errorMessage(e)}`)
    }
  }
}

export function createDataForSeoAuditor(opts: DataForSeoOptions): Auditor {
  const provider = createDataForSeoProvider(opts)
  return {
    name: 'dataforseo',
    capabilities: DATAFORSEO_CAPABILITIES,
    async audit(url: string, _page?: Page, _opts?: AuditOpts): Promise<AuditorReport> {
      const report = await provider(url)
      return attachExtractedRouteData(report.raw, url, 'dataforseo')
    },
  }
}
