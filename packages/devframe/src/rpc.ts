import type { RpcFunctionDefinitionAny } from 'devframe/rpc'
import type { PageAuditor } from './page-auditor'
import type { AuditorContext, PageAudit } from './shared/protocol'
import { defineRpcFunction } from 'devframe'
import { z } from 'zod'

const auditArgs = z.object({
  page: z.string().min(1).describe('A path such as `/blog/post`, or a full URL on the dev server.'),
  device: z.enum(['mobile', 'desktop']).optional().describe('The device to emulate. Defaults to `mobile`.'),
  reuse: z.boolean().optional().describe('Return the last audit of this page when no source file changed since. Defaults to false.'),
})

/** Types the result for the panel. The node side builds it, so it needs no runtime check. */
const auditResult = z.custom<PageAudit>()

/**
 * The node side's functions. Names are bare: the definition registers them
 * through a context scoped to the devframe id, so the wire names are
 * `unlighthouse:get-context` and `unlighthouse:audit-page`.
 */
export function createRpcFunctions(auditor: PageAuditor, context: () => AuditorContext): readonly RpcFunctionDefinitionAny[] {
  return [
    defineRpcFunction({
      name: 'get-context',
      type: 'query',
      jsonSerializable: true,
      handler: (): AuditorContext => context(),
    }),
    defineRpcFunction({
      name: 'audit-page',
      type: 'action',
      args: [auditArgs],
      returns: auditResult,
      agent: {
        title: 'Lighthouse page audit',
        description: 'Run Lighthouse on one page of the app the dev server serves, then read its category scores (performance, accessibility, best practices, SEO, agentic browsing), lab metrics (LCP, CLS, TBT, FCP, speed index, TTFB), and failing audits with the affected selectors. Scores include the previous audit of the same page, so call it again after a change to confirm the fix. Performance on a dev server reflects unbundled modules; trust its relative change, not its absolute value.',
      },
      handler: input => auditor.audit(input),
    }),
  ] as const
}
