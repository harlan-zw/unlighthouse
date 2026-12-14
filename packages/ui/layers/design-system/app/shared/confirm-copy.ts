/**
 * The strings `UiConfirmDialog` renders around the caller's own words. COPY.md
 * (Shared primitive assets) owns the defaults. A site that extends the layer
 * rewords them through `designSystem.confirmCopy` in its app.config.
 */
export interface ConfirmCopy {
  /** The second button, unless the caller passes `cancelLabel`. */
  readonly cancel: string
  /** The typed confirmation field label. `{phrase}` draws the phrase as code. */
  readonly typedLabel: string
}

export const CONFIRM_COPY: ConfirmCopy = {
  cancel: 'Cancel',
  typedLabel: 'Type {phrase} to confirm',
}

/** Lay a site's overrides over the defaults. Pure, so a test passes its own. */
export function resolveConfirmCopy(overrides: Partial<ConfirmCopy> | undefined): ConfirmCopy {
  return {
    cancel: overrides?.cancel ?? CONFIRM_COPY.cancel,
    typedLabel: overrides?.typedLabel ?? CONFIRM_COPY.typedLabel,
  }
}

/** The label split around `{phrase}`, so the phrase can render as code. A label without it puts the phrase last. */
export function splitTypedLabel(label: string): { readonly before: string, readonly after: string } {
  const at = label.indexOf('{phrase}')
  if (at === -1)
    return { before: `${label} `, after: '' }
  return {
    before: label.slice(0, at),
    after: label.slice(at + '{phrase}'.length),
  }
}
