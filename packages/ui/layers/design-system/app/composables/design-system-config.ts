import type { ConfirmCopy } from '../shared/confirm-copy'
import type { FailureCopy, FailureCopyOverrides } from '../shared/failure-copy'
import { tryUseNuxtApp, useAppConfig } from 'nuxt/app'
import { resolveConfirmCopy } from '../shared/confirm-copy'
import { resolveFailureCopy } from '../shared/failure-copy'

/**
 * The runtime brand seams a site sets under `designSystem` in app.config.
 * README (Brand seams) documents each key. Unset keys keep Nuxt SEO's
 * behaviour, so the layer's own app.config sets none of them.
 */
export interface DesignSystemAppConfig {
  /** Use the site's primary solid button theme for a CTA. Default neutral. */
  readonly button?: { readonly ctaColor?: 'neutral' | 'primary' }
  /** `UiTrend`'s `colored` when a caller passes none. Default false. */
  readonly trend?: { readonly colored?: boolean }
  /** `UiAtmosphere`'s grain and `bloom` mask when a caller passes none. Default off. */
  readonly atmosphere?: { readonly grain?: boolean, readonly bloomMask?: boolean }
  /** Rewords the failure copy (`FailureCopyOverrides`). */
  readonly failureCopy?: FailureCopyOverrides
  /** Rewords `UiConfirmDialog`'s own strings (`ConfirmCopy`). */
  readonly confirmCopy?: Partial<ConfirmCopy>
}

/** The site's `designSystem` app.config, or none outside a Nuxt app. Call it in setup. */
export function readDesignSystemConfig(): DesignSystemAppConfig {
  if (!tryUseNuxtApp())
    return {}
  return (useAppConfig().designSystem ?? {}) as DesignSystemAppConfig
}

/** The failure copy with the site's overrides applied. Call it in setup. */
export function readFailureCopy(): FailureCopy {
  return resolveFailureCopy(readDesignSystemConfig().failureCopy)
}

/** The confirm dialog copy with the site's overrides applied. Call it in setup. */
export function readConfirmCopy(): ConfirmCopy {
  return resolveConfirmCopy(readDesignSystemConfig().confirmCopy)
}
