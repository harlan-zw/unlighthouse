import type { InjectionKey } from 'vue'
import { inject } from 'vue'

/** Code-eject actions a UiEjectMenu can fire. Mirrors the menu's item set. */
export type EjectTrackAction = 'copy-cli' | 'copy-mcp' | 'copy-prompt' | 'open-chat' | 'view-schema'

/**
 * A code-eject was invoked from a UiEjectMenu. `action` + the implied
 * surface='eject-menu' are filled by the menu itself; `kind`/`variant` are
 * optional call-site enrichment (the menu can't know its domain entity).
 */
export interface EjectTrackEvent {
  action: EjectTrackAction
  /** Domain entity the menu was attached to, e.g. 'keyword' | 'competitor' | 'cwv'. */
  kind?: string
  /** Sub-variant within the kind (page goal, competitor focus, …). */
  variant?: string
}

export type EjectTracker = (event: EjectTrackEvent) => void

/**
 * Provide/inject seam so design-system's UiEjectMenu can emit eject telemetry
 * without importing the pro-features tracker (layer rule: design-system MUST
 * NOT depend on runtime services). pro-features provides the impl via an app
 * plugin; absent a provider this no-ops.
 */
export const ejectTrackerKey: InjectionKey<EjectTracker> = Symbol('eject-tracker')

const noop: EjectTracker = () => {}

export function useEjectTracker(): EjectTracker {
  return inject(ejectTrackerKey, noop)
}
