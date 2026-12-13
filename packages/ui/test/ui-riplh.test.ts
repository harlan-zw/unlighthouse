import { describe, expect, it } from 'vitest'
import {
  escalationSignalTags,
  executionLayerChipProps,
  extractRiplhProvenanceFields,
  extractRiplhRouteFields,
  formatAuditDuration,
  formatRiplhProvenanceBadge,
  summarizeExecutionLayers,
} from '../app/features/scan/riplh'

describe('riplh presentation helpers', () => {
  it('extracts optional route and provenance fields safely', () => {
    expect(extractRiplhRouteFields({
      executionLayer: 'hybrid-deduped',
      timingMs: 310,
      warningsCount: 2,
      hasRuntimeError: false,
    })).toEqual({
      executionLayer: 'hybrid-deduped',
      timingMs: 310,
      warningsCount: 2,
      hasRuntimeError: false,
    })

    expect(extractRiplhRouteFields({ executionLayer: 'unknown-value' })).toEqual({
      executionLayer: null,
      timingMs: undefined,
      warningsCount: undefined,
      hasRuntimeError: undefined,
    })

    expect(extractRiplhProvenanceFields({
      executionLayer: 'browser',
      browserProvenance: {
        inheritedFrom: null,
        scriptDiffScore: 0.14,
        budgetFallback: true,
        cdpCacheHits: 4,
        cdpCacheMisses: 1,
        cpuThrottleRate: 4,
      },
      escalation: {
        emptySpaShell: true,
        heavyJsTbtRisk: true,
        predictedTbtMs: 480,
        tbtRiskTier: 'high',
        usesImperativeWebmcp: false,
        prepaintMutationsApplied: true,
      },
    })).toEqual({
      executionLayer: 'browser',
      browserProvenance: {
        inheritedFrom: null,
        scriptDiffScore: 0.14,
        budgetFallback: true,
        cdpCacheHits: 4,
        cdpCacheMisses: 1,
        cpuThrottleRate: 4,
      },
      escalation: {
        emptySpaShell: true,
        heavyJsTbtRisk: true,
        predictedTbtMs: 480,
        tbtRiskTier: 'high',
        usesImperativeWebmcp: false,
        prepaintMutationsApplied: true,
      },
    })
  })

  it('summarizes execution layers across route rows', () => {
    const rows = [
      ...Array.from({ length: 3 }, () => ({ executionLayer: 'static' })),
      { executionLayer: 'browser' },
      { executionLayer: 'hybrid-deduped' },
      { executionLayer: null },
    ]
    expect(summarizeExecutionLayers(rows)).toEqual({
      staticCount: 3,
      browserCount: 1,
      dedupedCount: 1,
      total: 5,
      label: '3 static · 1 browser · 1 deduped',
    })
    expect(summarizeExecutionLayers([
      { executionLayer: null },
    ]).label).toBeNull()
  })

  it('formats layer chips, provenance badges, escalation tags, and durations', () => {
    expect(executionLayerChipProps('hybrid-deduped')).toEqual({
      label: 'deduped',
      purpose: 'status',
      status: 'neutral',
    })
    expect(formatRiplhProvenanceBadge({
      executionLayer: 'hybrid-deduped',
      browserProvenance: { inheritedFrom: 'https://example.com/pricing' },
    })).toEqual({
      text: 'riplh · deduped from /pricing',
      layer: 'hybrid-deduped',
      status: 'neutral',
    })
    expect(escalationSignalTags(
      {
        emptySpaShell: true,
        heavyJsTbtRisk: true,
        predictedTbtMs: 480,
        tbtRiskTier: 'high',
        usesImperativeWebmcp: true,
      },
      { budgetFallback: true },
    ).map(t => t.label)).toEqual([
      'Empty SPA shell',
      'Heavy JS TBT risk (high, ~480ms)',
      'Imperative WebMCP',
      'Budget fallback',
    ])
    expect(formatAuditDuration(420)).toBe('420ms')
    expect(formatAuditDuration(2150)).toBe('2.1s')
  })
})
