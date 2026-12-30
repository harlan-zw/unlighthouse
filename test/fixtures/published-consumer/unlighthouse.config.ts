// `scripts/check-published-packages.ts` copies this file into a project that has only `unlighthouse`.
import type { GenerateClientDeps } from 'unlighthouse'
import { generateClient } from 'unlighthouse'
import { defineUnlighthouseConfig } from 'unlighthouse/config'

export default defineUnlighthouseConfig({
  site: 'https://example.com',
  scanner: { device: 'mobile', exclude: [/private/] },
  lighthouseOptions: { onlyCategories: ['seo'], throttlingMethod: 'devtools' },
  server: { port: 5678 },
  defaultQueryParams: { preview: 'true' },
})

// Each wrong value below must be an error. An option that turned into `any` accepts it.

// @ts-expect-error unknown key
defineUnlighthouseConfig({ scannner: {} })
// @ts-expect-error unknown nested key
defineUnlighthouseConfig({ scanner: { devcie: 'mobile' } })
// @ts-expect-error unknown Lighthouse flag
defineUnlighthouseConfig({ lighthouseOptions: { onlyCategory: ['seo'] } })
// @ts-expect-error wrong server port
defineUnlighthouseConfig({ server: { port: true } })
// @ts-expect-error wrong query parameters
defineUnlighthouseConfig({ defaultQueryParams: 'preview=true' })
// @ts-expect-error wrong puppeteer options
defineUnlighthouseConfig({ puppeteerOptions: 42 })
// @ts-expect-error config hooks do not run in v1
defineUnlighthouseConfig({ hooks: { authenticate: () => {} } })
// @ts-expect-error unknown client option
void generateClient({ nonsense: true }, {} as GenerateClientDeps)
