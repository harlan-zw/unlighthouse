export function resolveBundleRuntimeNotice(report: unknown): string | null {
  if (!report || typeof report !== 'object' || Array.isArray(report))
    return null
  const r = report as Record<string, unknown>
  const prov = r.provenance && typeof r.provenance === 'object' && !Array.isArray(r.provenance)
    ? r.provenance as Record<string, unknown>
    : null
  const hasRequiresJsRuntime = r.requiresJsRuntime === true
    || (Array.isArray(r.requiresJsRuntime) && r.requiresJsRuntime.length > 0)
  const hasNotApplicableRuntime = Array.isArray(r.notApplicableAudits)
    && r.notApplicableAudits.some(id => id === 'unused-javascript' || id === 'bootup-time' || id === 'mainthread-work-breakdown')
  const isStaticLayer = r.executionLayer === 'static' || prov?.executionLayer === 'static'
  const perfUnavailable = prov?.performanceSource && typeof prov.performanceSource === 'object'
    && (prov.performanceSource as Record<string, unknown>)._tag === 'unavailable'
  if (hasRequiresJsRuntime || hasNotApplicableRuntime || isStaticLayer || perfUnavailable)
    return 'Static riplh mode skips JS runtime audits (unused-javascript, requiresJsRuntime). Enable browser execution for runtime JS coverage.'
  return null
}
