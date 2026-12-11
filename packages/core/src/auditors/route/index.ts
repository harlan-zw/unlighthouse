import type {
  AuditOpts,
  Auditor,
  AuditorCapabilities,
  AuditorReport,
  Category,
  NamedAuditor,
  Page,
  RateLimiter,
} from '@unlighthouse/contracts/ports'
import { ErrorCodes, UnlighthouseError } from '@unlighthouse/contracts/errors'

export { createUnstorageRateLimiter, type UnstorageRateLimiterOptions } from '../../rate-limiters/unstorage'
export { type CategoryAssignments, splitCategoriesAuditor, type SplitCategoriesOptions } from './split'
export { createTokenBucket, type RateRule, type TokenBucket } from './token-bucket'

export type PickFn = (
  auditors: NamedAuditor[],
  ctx: { url: string, auditOpts?: AuditOpts, requestedCategories?: string[] },
) => Auditor | Promise<Auditor>

export interface RouteAuditorsOptions {
  auditors: NamedAuditor[]
  pick: PickFn
}

function deriveCapabilities(auditors: NamedAuditor[]): AuditorCapabilities {
  if (!auditors.length) {
    return {
      reliablePerfScores: false,
      reliableFieldData: false,
      supportsThrottling: false,
      categories: [],
    }
  }
  const caps = auditors.map(a => a.auditor.capabilities)
  const categorySet = new Set<Category>()
  for (const c of caps) {
    for (const cat of c.categories)
      categorySet.add(cat)
  }
  return {
    // AND across booleans — router is "most restrictive" since any pick may serve any URL.
    reliablePerfScores: caps.every(c => c.reliablePerfScores),
    reliableFieldData: caps.every(c => c.reliableFieldData),
    supportsThrottling: caps.every(c => c.supportsThrottling),
    categories: [...categorySet],
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function categoriesFromAuditOpts(auditOpts?: AuditOpts): string[] {
  const fromFlags = auditOpts?.lighthouseFlags?.onlyCategories
  const settings = isRecord(auditOpts?.lighthouseConfig?.settings)
    ? auditOpts.lighthouseConfig.settings
    : undefined
  const fromConfig = settings?.onlyCategories
  const categories = Array.isArray(fromFlags)
    ? fromFlags
    : Array.isArray(fromConfig)
      ? fromConfig
      : []
  return categories.map(String).filter(Boolean)
}

function filterAuditorsByCategories(auditors: NamedAuditor[], categories: readonly string[]): NamedAuditor[] {
  if (!categories.length)
    return auditors

  const filtered = auditors.filter((a) => {
    const supported = new Set<string>(a.auditor.capabilities.categories)
    return categories.every(category => supported.has(category))
  })
  if (filtered.length)
    return filtered

  throw new UnlighthouseError({ code: ErrorCodes.NO_AUDITOR_AVAILABLE, message: `routeAuditors: no auditor supports Lighthouse categories: ${categories.join(', ')}` })
}

/**
 * Composes multiple named auditors into a single Auditor whose `audit(url)` is
 * dispatched through `pick(auditors, { url })`. The composed Auditor *is* an
 * Auditor — callers cannot distinguish it from a concrete one.
 *
 * `merge` and `race` strategies are deferred (D-019b).
 */
export function routeAuditors(opts: RouteAuditorsOptions): Auditor {
  const capabilities = deriveCapabilities(opts.auditors)
  // D-040: pin the picked backend for the duration of a sample group so N runs
  // of one route all hit the same adapter (computeMedianRun stays single-backend).
  // Keyed by (url, device); freed after the group's last sample.
  const sampleMemo = new Map<string, Auditor>()
  return {
    capabilities,
    async audit(url: string, page?: Page, auditOpts?: AuditOpts): Promise<AuditorReport> {
      const requestedCategories = categoriesFromAuditOpts(auditOpts)
      const candidates = filterAuditorsByCategories(opts.auditors, requestedCategories)
      const sample = auditOpts?.sample
      let picked: Auditor
      if (sample && sample.total > 1) {
        const key = `${url}|${auditOpts?.device ?? 'mobile'}`
        const cached = sampleMemo.get(key)
        if (cached && sample.index > 0) {
          picked = cached
        }
        else {
          picked = await opts.pick(candidates, { url, auditOpts, requestedCategories })
          sampleMemo.set(key, picked)
        }
        if (sample.index >= sample.total - 1)
          sampleMemo.delete(key)
      }
      else {
        picked = await opts.pick(candidates, { url, auditOpts, requestedCategories })
      }
      return picked.audit(url, page, auditOpts)
    },
    async close(): Promise<void> {
      await Promise.allSettled(opts.auditors.map(a => a.auditor.close?.()))
    },
  }
}

// ----- Pick helpers -----

/** Round-robin across auditors via a counter closure. */
export function roundRobinPick(): PickFn {
  let i = 0
  return (auditors) => {
    if (!auditors.length)
      throw new UnlighthouseError({ code: ErrorCodes.NO_AUDITOR_AVAILABLE, message: 'routeAuditors: no auditors configured' })
    const picked = auditors[i % auditors.length]
    if (!picked)
      throw new UnlighthouseError({ code: ErrorCodes.NO_AUDITOR_AVAILABLE, message: 'routeAuditors: no auditor selected' })
    i++
    return picked.auditor
  }
}

/**
 * Weighted random selection by name. Providers absent from the weights map
 * fall back to weight 1 (equal share) rather than 0 — keeps the strategy
 * useful as a "round-robin-ish" default when no config is supplied.
 * Passing an explicit `0` for a name still excludes it.
 */
export function weightedPick(weights: Record<string, number>): PickFn {
  return (auditors) => {
    if (!auditors.length)
      throw new UnlighthouseError({ code: ErrorCodes.NO_AUDITOR_AVAILABLE, message: 'routeAuditors: no auditors configured' })
    const weightOf = (name: string) =>
      Object.hasOwn(weights, name)
        ? weights[name]!
        : 1
    const total = auditors.reduce((sum, a) => sum + weightOf(a.name), 0)
    if (total <= 0) {
      const fallback = auditors[0]
      if (!fallback)
        throw new UnlighthouseError({ code: ErrorCodes.NO_AUDITOR_AVAILABLE, message: 'routeAuditors: no auditors configured' })
      return fallback.auditor
    }
    let target = Math.random() * total
    for (const a of auditors) {
      target -= weightOf(a.name)
      if (target <= 0)
        return a.auditor
    }
    const fallback = auditors[auditors.length - 1]
    if (!fallback)
      throw new UnlighthouseError({ code: ErrorCodes.NO_AUDITOR_AVAILABLE, message: 'routeAuditors: no auditor selected' })
    return fallback.auditor
  }
}

/**
 * Returns the first auditor whose bucket (keyed by auditor name) has capacity,
 * consuming one token from it. Backed by a {@link RateLimiter} port so any
 * adapter (unstorage counter, Cloudflare `RateLimiterDO`) works unchanged.
 * Throws if none pass — wrap with a fallback policy.
 */
export function rateLimitedPick(limiter: RateLimiter): PickFn {
  return async (auditors) => {
    for (const a of auditors) {
      const { allowed } = await limiter.check(a.name)
      if (allowed) {
        await limiter.consume(a.name)
        return a.auditor
      }
    }
    throw new UnlighthouseError({ code: ErrorCodes.NO_AUDITOR_AVAILABLE, message: 'rateLimitedPick: no auditor passed rate-limit check' })
  }
}

/**
 * Composes auditors into a single Auditor that tries each in order; on error
 * advances to the next. Throws only if every auditor fails (aggregated).
 * Use this instead of `routeAuditors({ pick: fallbackPick() })` — fallback
 * semantics need to observe the audit error, which `PickFn` cannot.
 */
export function fallbackAuditor(auditors: NamedAuditor[]): Auditor {
  if (!auditors.length)
    throw new UnlighthouseError({ code: ErrorCodes.CONFIG_INVALID, message: 'fallbackAuditor: at least one auditor required' })
  const capabilities = deriveCapabilities(auditors)
  return {
    capabilities,
    async audit(url: string, page?: Page, auditOpts?: AuditOpts): Promise<AuditorReport> {
      const requestedCategories = categoriesFromAuditOpts(auditOpts)
      const candidates = filterAuditorsByCategories(auditors, requestedCategories)
      const errors: unknown[] = []
      for (const a of candidates) {
        try {
          return await a.auditor.audit(url, page, auditOpts)
        }
        catch (err) {
          errors.push(err)
        }
      }
      throw new AggregateError(errors, `fallbackAuditor: all ${candidates.length} auditors failed for ${url}`)
    },
    async close(): Promise<void> {
      await Promise.allSettled(auditors.map(a => a.auditor.close?.()))
    },
  }
}

/** Picks the auditor whose name matches `predicate(url)`. */
export function predicatePick(predicate: (url: string) => string): PickFn {
  return (auditors, { url }) => {
    const name = predicate(url)
    const match = auditors.find(a => a.name === name)
    if (!match)
      throw new UnlighthouseError({ code: ErrorCodes.NO_AUDITOR_AVAILABLE, message: `predicatePick: no auditor named "${name}" for ${url}` })
    return match.auditor
  }
}
