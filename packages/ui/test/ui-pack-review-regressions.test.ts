import { describe, expect, it } from 'vitest'
import { resolveBundleRuntimeNotice } from '../app/features/scan/components/packs/bundle-runtime'
import { resolvePackCaveat } from '../app/features/scan/components/packs/pack-caveat'
import { formatRouteCount } from '../app/features/scan/pack-presentation'

describe('pack presentation', () => {
  it('formats singular and plural route counts', () => {
    expect(formatRouteCount(0)).toBe('0 routes')
    expect(formatRouteCount(1)).toBe('1 route')
    expect(formatRouteCount(2)).toBe('2 routes')
  })

  it('surfaces a runtime notice when bundle audits are skipped in static riplh mode', () => {
    expect(resolveBundleRuntimeNotice({ findings: [] })).toBeNull()
    expect(resolveBundleRuntimeNotice({ requiresJsRuntime: true })).toContain('requiresJsRuntime')
    expect(resolveBundleRuntimeNotice({
      notApplicableAudits: ['unused-javascript'],
    })).toContain('unused-javascript')
    expect(resolveBundleRuntimeNotice({
      provenance: { executionLayer: 'static' },
    })).toContain('Static riplh')
    expect(resolveBundleRuntimeNotice({
      provenance: {
        performanceSource: { _tag: 'unavailable', reason: 'static' },
      },
    })).toContain('Static riplh')
  })

  it('surfaces concise pack provenance and coverage caveats without duplicating findings coverage', () => {
    expect(resolvePackCaveat(null)).toBeNull()
    expect(resolvePackCaveat({
      provenance: { executionLayer: 'static' },
    })).toBe('Static audit without browser execution')
    expect(resolvePackCaveat({
      provenance: {
        browserProvenance: { budgetFallback: true },
      },
    })).toBe('Browser budget reached; static fallback used')
    expect(resolvePackCaveat({
      metrics: [
        {
          source: 'lab',
          coverage: { eligible: 4, analysed: 2, missing: 2 },
        },
      ],
    })).toBe('Lighthouse lab results · Measurements available for 2 of 4 entries')
    expect(resolvePackCaveat({
      metrics: [
        {
          source: 'lab',
          coverage: { eligible: 4, analysed: 4, missing: 0 },
        },
        {
          source: 'field',
          coverage: { eligible: 4, analysed: 4, missing: 0 },
        },
      ],
    })).toBe('Mixed measurement sources across metrics')
    expect(resolvePackCaveat({
      coverage: { eligible: 4, analysed: 2, missing: 2 },
      findings: [],
    })).toBeNull()
  })
})
