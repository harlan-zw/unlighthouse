import type { SlotTextOptions } from '../utils/slot-text'
import type { UiIcon as UiIconName } from './ui-icons'

// `UiStat`'s props. They live in this module, not the SFC, so a consumer can
// name them in its own `defineProps`: the Vue SFC compiler resolves a type
// from a package `.ts` file and not from a package `.vue` file.

type Datum = Record<string, number | string>

export interface UiStatProps {
  // link
  to?: string

  // label
  icon?: UiIconName
  title?: string
  tooltip?: string
  tooltipDescription?: string

  // value
  value?: string | number | null
  suffix?: string
  valueClass?: string
  format?: (n: number) => string

  // trend
  trend?: number | null
  /**
   * Formats the trend magnitude. The value `format` never applies: the trend is
   * a percent or a delta, so a currency formatter printed "+$12.5%".
   */
  trendFormat?: (n: number) => string
  trendSuffix?: string
  trendLabel?: string
  invertTrend?: boolean
  /**
   * Trend color budget (DESIGN.md Composition): colored success/error trends
   * belong to the hero zone only. Default renders neutral; `UiStats
   * variant="cards"` (the hero pattern) opts its stats in automatically.
   */
  trendColored?: boolean

  // sparkline
  sparkline?: Datum[]

  // sizing
  size?: 'sm' | 'md' | 'lg'
  /** Keep report-visible labels and deltas at the 14px readable tier. */
  readableLabels?: boolean

  // state
  loading?: boolean

  /**
   * Rolls compact metric values when they change. Defaults on for numeric-ish
   * values; pass false for dense/realtime surfaces or object options to tune.
   */
  animatedValue?: boolean | SlotTextOptions

  // threshold alerting
  status?: 'crisis' | 'warning' | 'good'

  // render the value area inside a card, keeping the header outside
  card?: boolean
}
