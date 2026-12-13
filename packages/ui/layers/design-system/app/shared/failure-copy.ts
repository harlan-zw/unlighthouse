import type { WidgetFailureCopy, WidgetFailureTag } from './widget-failure'
import { WIDGET_FAILURE_COPY } from './widget-failure'

/**
 * Every string the failure surfaces render: `UiWidgetState`, `UiDataList` and
 * `UiErrorState`. COPY.md (Shared primitive assets) owns the defaults. A site
 * that extends the layer rewords them through `designSystem.failureCopy` in its
 * app.config. Whether a failure is retryable is behaviour, so no override
 * reaches it.
 */
export interface FailureCopy {
  readonly failures: Readonly<Record<WidgetFailureTag, WidgetFailureCopy>>
  /** The retry button on `UiWidgetState` and `UiDataList`. */
  readonly retryLabel: string
  /** The retry button on `UiErrorState`. */
  readonly errorStateRetryLabel: string
  /** The next-step line `UiErrorState` shows under copy a caller wrote. */
  readonly nextStep: string
}

/** What a site may reword. Each key it leaves out keeps the default. */
export interface FailureCopyOverrides {
  readonly failures?: { readonly [K in WidgetFailureTag]?: Partial<Pick<WidgetFailureCopy, 'title' | 'body'>> }
  readonly retryLabel?: string
  readonly errorStateRetryLabel?: string
  readonly nextStep?: string
}

export const FAILURE_COPY: FailureCopy = {
  failures: WIDGET_FAILURE_COPY,
  retryLabel: 'Retry',
  errorStateRetryLabel: 'Try again',
  nextStep: 'Try again in a moment. If it keeps happening, contact support.',
}

const FAILURE_TAGS = Object.keys(WIDGET_FAILURE_COPY) as WidgetFailureTag[]

/** Lay a site's overrides over the defaults. Pure, so a test passes its own. */
export function resolveFailureCopy(overrides: FailureCopyOverrides | undefined): FailureCopy {
  if (!overrides)
    return FAILURE_COPY
  const failures = Object.fromEntries(FAILURE_TAGS.map((tag) => {
    const base = FAILURE_COPY.failures[tag]
    const own = overrides.failures?.[tag]
    return [
      tag,
      { title: own?.title ?? base.title, body: own?.body ?? base.body, retryable: base.retryable },
    ]
  })) as Record<WidgetFailureTag, WidgetFailureCopy>
  return {
    failures,
    retryLabel: overrides.retryLabel ?? FAILURE_COPY.retryLabel,
    errorStateRetryLabel: overrides.errorStateRetryLabel ?? FAILURE_COPY.errorStateRetryLabel,
    nextStep: overrides.nextStep ?? FAILURE_COPY.nextStep,
  }
}
