import type { AuditorContext, PageAudit, PageAuditInput, PageLocation } from '../src/shared/protocol'

/** What the panel needs from where it runs: a devframe dock now, a browser extension later. */
export interface PanelHost {
  context: () => Promise<{ _tag: 'Ok', context: AuditorContext } | { _tag: 'Unavailable', message: string }>
  audit: (input: PageAuditInput) => Promise<PageAudit>
  /** Follows the page in view and returns a stop function. `null` when the panel cannot see a page. */
  followPage: ((onPage: (location: PageLocation) => void) => () => void) | null
  /** Calls `onChange` after each hot update and returns a stop function. `null` when the host has no dev server. */
  onSourceChange: ((onChange: () => void) => () => void) | null
}

export function errorMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : String(error)
}
