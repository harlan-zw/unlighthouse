import type { SemanticStatus } from '#layers/design-system/app/composables/semanticColors'
import { formatMs } from '../../utils/format'

export type ExecutionLayer = 'static' | 'browser' | 'hybrid-deduped'

export interface BrowserProvenanceInfo {
  inheritedFrom?: string | null
  scriptDiffScore?: number | null
  budgetFallback?: boolean | null
  cdpCacheHits?: number | null
  cdpCacheMisses?: number | null
  cpuThrottleRate?: number | null
}

export interface EscalationInfo {
  emptySpaShell?: boolean | null
  usesImperativeWebmcp?: boolean | null
  heavyJsTbtRisk?: boolean | null
  predictedTbtMs?: number | null
  tbtRiskTier?: string | null
  prepaintMutationsApplied?: boolean | null
}

export interface RiplhRouteFields {
  executionLayer?: ExecutionLayer | null
  timingMs?: number | null
  warningsCount?: number | null
  hasRuntimeError?: boolean | null
}

export interface RiplhProvenanceFields {
  executionLayer?: ExecutionLayer | null
  browserProvenance?: BrowserProvenanceInfo | null
  escalation?: EscalationInfo | null
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object'
    ? value as Record<string, unknown>
    : null
}

function optionalBool(value: unknown): boolean | null | undefined {
  if (typeof value === 'boolean')
    return value
  return value === null
    ? null
    : undefined
}

function optionalNum(value: unknown): number | null | undefined {
  if (typeof value === 'number' && Number.isFinite(value))
    return value
  return value === null
    ? null
    : undefined
}

function optionalStr(value: unknown): string | null | undefined {
  if (typeof value === 'string')
    return value
  return value === null
    ? null
    : undefined
}

export function normalizeExecutionLayer(value: unknown): ExecutionLayer | null {
  if (value === 'static' || value === 'browser' || value === 'hybrid-deduped')
    return value
  return null
}

export function extractRiplhRouteFields(value: unknown): RiplhRouteFields {
  const rec = asRecord(value)
  if (!rec)
    return {}
  return {
    executionLayer: normalizeExecutionLayer(rec.executionLayer),
    timingMs: optionalNum(rec.timingMs),
    warningsCount: optionalNum(rec.warningsCount),
    hasRuntimeError: optionalBool(rec.hasRuntimeError),
  }
}

export function extractRiplhProvenanceFields(value: unknown): RiplhProvenanceFields {
  const rec = asRecord(value)
  if (!rec)
    return {}

  const bpRec = asRecord(rec.browserProvenance)
  const escRec = asRecord(rec.escalation)

  const browserProvenance: BrowserProvenanceInfo | null | undefined = bpRec
    ? {
        inheritedFrom: optionalStr(bpRec.inheritedFrom),
        scriptDiffScore: optionalNum(bpRec.scriptDiffScore),
        budgetFallback: optionalBool(bpRec.budgetFallback),
        cdpCacheHits: optionalNum(bpRec.cdpCacheHits),
        cdpCacheMisses: optionalNum(bpRec.cdpCacheMisses),
        cpuThrottleRate: optionalNum(bpRec.cpuThrottleRate),
      }
    : rec.browserProvenance === null
      ? null
      : undefined

  const escalation: EscalationInfo | null | undefined = escRec
    ? {
        emptySpaShell: optionalBool(escRec.emptySpaShell),
        usesImperativeWebmcp: optionalBool(escRec.usesImperativeWebmcp),
        heavyJsTbtRisk: optionalBool(escRec.heavyJsTbtRisk),
        predictedTbtMs: optionalNum(escRec.predictedTbtMs),
        tbtRiskTier: optionalStr(escRec.tbtRiskTier),
        prepaintMutationsApplied: optionalBool(escRec.prepaintMutationsApplied),
      }
    : rec.escalation === null
      ? null
      : undefined

  return {
    executionLayer: normalizeExecutionLayer(rec.executionLayer),
    browserProvenance,
    escalation,
  }
}

export function formatExecutionLayerLabel(layer: string | null | undefined): string | null {
  switch (layer) {
    case 'static':
      return 'static'
    case 'browser':
      return 'browser'
    case 'hybrid-deduped':
      return 'deduped'
    default:
      return null
  }
}

export function formatActiveAuditLayer(layer: string | null | undefined): string | null {
  if (!layer)
    return null
  return formatExecutionLayerLabel(layer) ?? layer
}

export function executionLayerChipProps(layer: string | null | undefined): {
  label: string
  purpose: 'tag' | 'status'
  status: SemanticStatus
} | null {
  const normalized = normalizeExecutionLayer(layer)
  if (!normalized)
    return null
  switch (normalized) {
    case 'static':
      return { label: 'static', purpose: 'tag', status: 'neutral' }
    case 'browser':
      return { label: 'browser', purpose: 'status', status: 'info' }
    case 'hybrid-deduped':
      return { label: 'deduped', purpose: 'status', status: 'neutral' }
  }
}

export function shortRoutePath(urlOrPath: string): string {
  try {
    const parsed = new URL(urlOrPath)
    return `${parsed.pathname || '/'}${parsed.hash.startsWith('#/')
      ? parsed.hash
      : ''}${parsed.search}`
  }
  catch {
    return urlOrPath || '/'
  }
}

export function formatAuditDuration(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms) || ms < 0)
    return '—'
  if (ms < 1000)
    return `${Math.round(ms)}ms`
  if (ms < 60_000)
    return `${(ms / 1000).toFixed(1)}s`
  return formatMs(ms)
}

export function formatRiplhProvenanceBadge(
  provenance: RiplhProvenanceFields,
  auditor?: string | null,
): { text: string, layer: ExecutionLayer | null, status: SemanticStatus } | null {
  const layer = provenance.executionLayer ?? null
  if (layer) {
    if (layer === 'hybrid-deduped') {
      const inheritedFrom = provenance.browserProvenance?.inheritedFrom
      return {
        text: inheritedFrom
          ? `riplh · deduped from ${shortRoutePath(inheritedFrom)}`
          : 'riplh · deduped',
        layer,
        status: 'neutral',
      }
    }
    return {
      text: `riplh · ${layer}`,
      layer,
      status: layer === 'browser'
        ? 'info'
        : 'neutral',
    }
  }
  if (auditor === 'riplh')
    return { text: 'riplh', layer: null, status: 'neutral' }
  if (auditor)
    return { text: auditor, layer: null, status: 'neutral' }
  return null
}

export interface ExecutionLayerSummary {
  staticCount: number
  browserCount: number
  dedupedCount: number
  total: number
  label: string | null
}

export function summarizeExecutionLayers(rows: ReadonlyArray<unknown>): ExecutionLayerSummary {
  let staticCount = 0
  let browserCount = 0
  let dedupedCount = 0

  for (const row of rows) {
    const { executionLayer } = extractRiplhRouteFields(row)
    if (executionLayer === 'static')
      staticCount++
    else if (executionLayer === 'browser')
      browserCount++
    else if (executionLayer === 'hybrid-deduped')
      dedupedCount++
  }

  const total = staticCount + browserCount + dedupedCount
  if (total === 0) {
    return {
      staticCount,
      browserCount,
      dedupedCount,
      total,
      label: null,
    }
  }

  const parts: string[] = []
  if (staticCount > 0)
    parts.push(`${staticCount} static`)
  if (browserCount > 0)
    parts.push(`${browserCount} browser`)
  if (dedupedCount > 0)
    parts.push(`${dedupedCount} deduped`)

  return {
    staticCount,
    browserCount,
    dedupedCount,
    total,
    label: parts.join(' · '),
  }
}

export interface EscalationSignalTag {
  key: string
  label: string
  status: SemanticStatus
}

export function escalationSignalTags(
  escalation: EscalationInfo | null | undefined,
  browserProvenance?: BrowserProvenanceInfo | null,
): EscalationSignalTag[] {
  const tags: EscalationSignalTag[] = []
  if (escalation?.emptySpaShell)
    tags.push({ key: 'emptySpaShell', label: 'Empty SPA shell', status: 'warning' })
  if (escalation?.heavyJsTbtRisk) {
    const tbtDetails: string[] = []
    if (escalation.tbtRiskTier)
      tbtDetails.push(escalation.tbtRiskTier)
    if (typeof escalation.predictedTbtMs === 'number')
      tbtDetails.push(`~${Math.round(escalation.predictedTbtMs)}ms`)
    const suffix = tbtDetails.length
      ? ` (${tbtDetails.join(', ')})`
      : ''
    tags.push({ key: 'heavyJsTbtRisk', label: `Heavy JS TBT risk${suffix}`, status: 'warning' })
  }
  if (escalation?.usesImperativeWebmcp)
    tags.push({ key: 'usesImperativeWebmcp', label: 'Imperative WebMCP', status: 'info' })
  if (escalation?.prepaintMutationsApplied)
    tags.push({ key: 'prepaintMutationsApplied', label: 'Prepaint mutations', status: 'info' })
  if (browserProvenance?.budgetFallback)
    tags.push({ key: 'budgetFallback', label: 'Budget fallback', status: 'warning' })
  return tags
}
