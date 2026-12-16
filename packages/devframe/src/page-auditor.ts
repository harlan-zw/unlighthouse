// Runs page audits for the node side. It owns the auditor's lifetime: the
// riplh auditor may start Chrome, so it starts on the first audit and closes
// after a quiet period. It also joins concurrent audits of the same page and
// keeps each page's last scores, so the panel and agents see the change.

import type { Auditor } from '@unlighthouse/contracts/ports'
import type { CategoryId, Device, PageAudit, PageAuditInput } from './shared/protocol'
import type { TargetPolicy } from './target'
import { summarizeReport } from './summary'
import { resolveTarget } from './target'

export interface PageAuditorOptions {
  createAuditor: () => Auditor
  policy: TargetPolicy
  /** True when the URL is on a dev server, so build audits are marked. */
  devServer?: (url: URL) => boolean
  /** True when the host reports source changes through `markChanged`. */
  tracksChanges?: boolean
  /** Close the auditor, and any Chrome it started, after this many idle milliseconds. */
  idleCloseMs?: number
  now?: () => number
}

export interface PageAuditor {
  audit: (input: PageAuditInput) => Promise<PageAudit>
  /** Records a source change, so later `reuse` audits run fresh. */
  markChanged: () => void
  close: () => Promise<void>
}

const NETWORK_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EHOSTUNREACH',
  'ETIMEDOUT',
  'UND_ERR_CONNECT_TIMEOUT',
])

function errorMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : String(error)
}

/** A refused connection usually means the dev server stopped or the port changed. */
function networkCode(error: unknown): string | null {
  for (let current: unknown = error, depth = 0; current && depth < 5; depth++) {
    const code = (current as { code?: unknown }).code
    if (typeof code === 'string' && NETWORK_CODES.has(code))
      return code
    const match = errorMessage(current).match(/\b(ECONNREFUSED|ECONNRESET|ENOTFOUND|EAI_AGAIN|EHOSTUNREACH|ETIMEDOUT)\b/)
    if (match)
      return match[1]!
    current = (current as { cause?: unknown }).cause
  }
  return null
}

/** riplh found no Chrome, or the configured binary does not exist. */
function missingChrome(error: unknown): { executablePath: string | null } | null {
  const message = errorMessage(error)
  if (/No Chrome or chrome-headless-shell executable found/i.test(message))
    return { executablePath: null }
  const spawn = message.match(/^spawn (\S+) ENOENT/)
  return spawn
    ? { executablePath: spawn[1]! }
    : null
}

export function createPageAuditor(options: PageAuditorOptions): PageAuditor {
  const now = options.now ?? Date.now
  const idleCloseMs = options.idleCloseMs ?? 60_000
  let auditor: Auditor | null = null
  let active = 0
  let idleTimer: ReturnType<typeof setTimeout> | null = null
  const inflight = new Map<string, Promise<PageAudit>>()
  /** Without change tracking, a reused audit could be stale, so `reuse` is ignored. */
  const tracksChanges = options.tracksChanges ?? false
  let changes = 0
  const latest = new Map<string, { audit: PageAudit, changes: number }>()
  const previous = new Map<string, { capturedAt: string, scores: Partial<Record<CategoryId, number | null>> }>()

  async function closeAuditor(): Promise<void> {
    const current = auditor
    auditor = null
    await current?.close?.()
  }

  function scheduleClose(): void {
    if (idleTimer)
      clearTimeout(idleTimer)
    idleTimer = setTimeout(() => {
      idleTimer = null
      if (active === 0)
        void closeAuditor()
    }, idleCloseMs)
    idleTimer.unref?.()
  }

  async function run(url: URL, device: Device, key: string): Promise<PageAudit> {
    active++
    if (idleTimer) {
      clearTimeout(idleTimer)
      idleTimer = null
    }
    auditor ??= options.createAuditor()
    const started = now()
    try {
      const report = await auditor.audit(url.href, undefined, { device })
      if (report.runtimeError?.message)
        return { _tag: 'Failed', url: url.href, message: report.runtimeError.message }
      const audit = summarizeReport({
        report,
        url: url.href,
        device,
        durationMs: now() - started,
        previous: previous.get(key) ?? null,
        devServer: options.devServer?.(url) ?? false,
      })
      previous.set(key, {
        capturedAt: audit.capturedAt,
        scores: Object.fromEntries(audit.categories.map(category => [category.id, category.score])),
      })
      return audit
    }
    catch (error) {
      const code = networkCode(error)
      if (code) {
        return {
          _tag: 'Unreachable',
          url: url.href,
          message: code === 'ECONNREFUSED'
            ? 'connection refused'
            : code,
        }
      }
      const chrome = missingChrome(error)
      if (chrome)
        return { _tag: 'ChromeMissing', url: url.href, executablePath: chrome.executablePath }
      return {
        _tag: 'Failed',
        url: url.href,
        message: errorMessage(error),
      }
    }
    finally {
      active--
      if (active === 0)
        scheduleClose()
    }
  }

  return {
    audit(input) {
      const target = resolveTarget(input.page, options.policy)
      if (target._tag !== 'Ok')
        return Promise.resolve(target)
      const device = input.device ?? 'mobile'
      const key = `${device} ${target.url.href}`
      const running = inflight.get(key)
      if (running)
        return running
      const last = latest.get(key)
      if (input.reuse && tracksChanges && last?.changes === changes)
        return Promise.resolve(last.audit)
      const startedAt = changes
      const audit = run(target.url, device, key)
        .then((result) => {
          if (result._tag === 'Ok')
            latest.set(key, { audit: result, changes: startedAt })
          return result
        })
        .finally(() => inflight.delete(key))
      inflight.set(key, audit)
      return audit
    },
    markChanged() {
      changes++
    },
    async close() {
      if (idleTimer)
        clearTimeout(idleTimer)
      await closeAuditor()
    },
  }
}
