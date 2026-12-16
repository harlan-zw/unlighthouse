import type { Auditor } from '@unlighthouse/contracts/ports'
import type { DevframeDefinition } from 'devframe'
import type { AuditorContext, SourceChanges } from './shared/protocol'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { createRiplhAuditor } from '@unlighthouse/core/auditors/riplh'
import { defineDevframe } from 'devframe'
import pkg from '../package.json' with { type: 'json' }
import { createPageAuditor } from './page-auditor'
import { createRpcFunctions } from './rpc'
import { CHANGES_STATE, DEVFRAME_ID } from './shared/protocol'
import { originOf } from './target'

export interface UnlighthouseDevframeOptions {
  /**
   * A deployed origin the devtool may also audit, such as `https://example.com`.
   * A bare path resolves against it when the dev server address is unknown.
   * Loopback hosts are always allowed.
   */
  site?: string
  /**
   * `auto` (default) reads the HTML first and starts Chrome only when the page
   * needs a browser. `static` never starts Chrome. `browser` always does.
   */
  layer?: 'auto' | 'static' | 'browser'
  /**
   * A Chrome or chrome-headless-shell binary. Defaults to `RIPLH_CHROME_PATH`,
   * `CHROME_PATH`, Playwright's chrome-headless-shell, then the system Chrome.
   */
  executablePath?: string
  /** Close Chrome after this many idle milliseconds. Defaults to 60 seconds. */
  idleCloseMs?: number
  /** Replace the auditor, for tests or a remote Lighthouse service. */
  auditor?: Auditor
}

/** What a host adapter knows about the dev server. The Vite plugin and the Nuxt module set it. */
export interface DevServerInfo {
  /** The dev server's URLs, first one preferred, once it listens. */
  urls: () => readonly string[]
  /** Calls `fn` after each hot update, so the panel can audit again. */
  onChange?: (fn: () => void) => void
  /** Calls `fn` when the dev server closes, so Chrome closes with it. */
  onClose?: (fn: () => void) => void
}

/**
 * The built panel and page script ship in this package's `dist/`. Resolve them
 * through the package's own `package.json`, so the path holds from source, from
 * the build, and under a bundler that moves this module into a shared chunk.
 */
function packageDir(): string {
  return dirname(createRequire(import.meta.url).resolve(`${pkg.name}/package.json`))
}

/** The brand mark's five chromatic sparks, as a dock icon. */
const ICON = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><g style="isolation:isolate"><path fill="#0EA5E9" style="mix-blend-mode:multiply" d="M78 30Q86 113 138 128Q86 143 78 226Q70 143 18 128Q70 113 78 30Z"/><path fill="#10B981" style="mix-blend-mode:multiply" d="M128 30Q136 113 188 128Q136 143 128 226Q120 143 68 128Q120 113 128 30Z"/><path fill="#F43F5E" style="mix-blend-mode:multiply" d="M178 30Q186 113 238 128Q186 143 178 226Q170 143 118 128Q170 113 178 30Z"/></g></svg>')}`

/**
 * The Unlighthouse devframe: Lighthouse scores, lab metrics, and failing audits
 * for the page in view, audited by the dev server with Unlighthouse's riplh
 * auditor.
 *
 * Mount it in Vite DevTools with `@unlighthouse/devframe/vite`, in Nuxt
 * DevTools with `@unlighthouse/devframe/nuxt`, or pass it to any devframe hub.
 */
export function createUnlighthouseDevframe(options: UnlighthouseDevframeOptions = {}, devServer?: DevServerInfo): DevframeDefinition {
  const dir = packageDir()
  const layer = options.layer ?? 'auto'
  const site = options.site
    ? originOf(options.site)
    : null

  function devServerOrigins(): string[] {
    return (devServer?.urls() ?? []).map(originOf).filter((origin): origin is string => !!origin)
  }

  return defineDevframe({
    id: DEVFRAME_ID,
    name: 'Unlighthouse',
    version: pkg.version,
    packageName: pkg.name,
    importMetaUrl: import.meta.url,
    homepage: pkg.homepage,
    description: pkg.description,
    icon: ICON,
    clientAssets: join(dir, 'dist/client'),
    dock: {
      category: 'web',
      clientScript: {
        importFrom: join(dir, 'dist/client-script/index.mjs'),
      },
    },
    // Audits run on the node side. A static build has nothing to show.
    capabilities: { build: false },
    async setup(ctx) {
      const pageAuditor = createPageAuditor({
        createAuditor: () => options.auditor ?? createRiplhAuditor({
          layer,
          executablePath: options.executablePath,
          site: site ?? undefined,
        }),
        idleCloseMs: options.idleCloseMs,
        tracksChanges: !!devServer?.onChange,
        // Build audits fail on every dev server page, but not on the `site` origin.
        devServer: url => ctx.mode === 'dev' && devServerOrigins().includes(url.origin),
        policy: {
          origin: () => devServerOrigins()[0] ?? site,
          allowedOrigins: () => site
            ? [
                ...devServerOrigins(),
                site,
              ]
            : devServerOrigins(),
        },
      })
      const context = (): AuditorContext => ({
        origin: devServerOrigins()[0] ?? site,
        devServer: ctx.mode === 'dev' && !!devServer,
        layer,
        version: pkg.version,
      })
      devServer?.onClose?.(() => void pageAuditor.close())
      if (devServer?.onChange) {
        const changes = await ctx.rpc.sharedState.get<SourceChanges>(CHANGES_STATE, {
          initialValue: { count: 0 },
        })
        devServer.onChange(() => {
          pageAuditor.markChanged()
          changes.mutate((state) => {
            state.count++
          })
        })
      }
      const scoped = ctx.scope(DEVFRAME_ID)
      for (const fn of createRpcFunctions(pageAuditor, context))
        scoped.rpc.register(fn)
    },
  })
}

export default createUnlighthouseDevframe

export type { AuditLayer, AuditorContext, CategoryId, CategoryScore, Device, Finding, FindingItem, Metric, MetricId, PageAudit, PageAuditInput, PageLocation } from './shared/protocol'
export { summarizeReport } from './summary'
