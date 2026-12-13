export type UiStatusStripTone
  = | 'healthy'
    | 'partial'
    | 'growing'
    | 'warning'
    | 'fault'
    | 'unobserved'
    | 'pending'
    | 'operational'

export interface UiStatusStripTick {
  key: string
  tone: UiStatusStripTone
  /** Optional tooltip shown on hover/focus for non-interactive strips. */
  tooltip?: string
  /** Accessible label used for interactive scrubbable ticks. */
  ariaLabel?: string
}
