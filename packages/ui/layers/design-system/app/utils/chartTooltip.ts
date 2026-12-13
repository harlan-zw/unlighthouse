// One readout for every chart hover. Unovis inserts a crosshair template as
// HTML, and some charts mount that tooltip on `document.body`, outside any
// scoped style, so the layout lives in inline styles on design tokens. The
// Vue twin for `UiChartTooltip` slots is `UiChartTooltipRow`: both draw the
// same row, so a hover reads the same on every chart.
//
// Row anatomy: a 2px line key in the series colour, the value in strong ink,
// then the series name. An optional previous-period line follows under it with
// a dashed key. Text never drops under 12px.

export interface ChartTooltipRow {
  /** Series colour, any CSS colour. */
  color: string
  /** Series name. */
  label: string
  /** The formatted value. */
  value: string
  /** Secondary text after the name, such as a share of the total. */
  detail?: string
  /** The formatted previous-period value, for the comparison line. */
  previous?: string
}

export interface ChartTooltipOptions {
  /** A formatted total, shown at the end of the header line. */
  total?: string
  /** Names the previous-period line. Defaults to "Previous period". */
  previousLabel?: string
}

export function escapeChartTooltipHtml(value: unknown): string {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll('\'', '&#39;')
}

const NAME_STYLE = 'min-width:0;max-width:240px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap'

function renderRow(row: ChartTooltipRow, previousLabel: string): string {
  const color = escapeChartTooltipHtml(row.color)
  const detail = row.detail
    ? ` <span style="color:var(--ui-text-dimmed)">${escapeChartTooltipHtml(row.detail)}</span>`
    : ''
  const current = `<span aria-hidden="true" style="width:12px;height:2px;border-radius:2px;background:${color}"></span>`
    + `<span style="font-weight:600;color:var(--ui-text-highlighted);text-align:right">${escapeChartTooltipHtml(row.value)}</span>`
    + `<span style="${NAME_STYLE};color:var(--ui-text-muted)">${escapeChartTooltipHtml(row.label)}${detail}</span>`
  if (row.previous == null)
    return current
  return `${current}<span aria-hidden="true" style="width:12px;height:0;border-top:2px dashed ${color};opacity:0.5"></span>`
    + `<span style="color:var(--ui-text-muted);text-align:right">${escapeChartTooltipHtml(row.previous)}</span>`
    + `<span style="${NAME_STYLE};color:var(--ui-text-dimmed)">${escapeChartTooltipHtml(previousLabel)}</span>`
}

/** Renders the shared chart readout: a header line, then one row per series. */
export function renderChartTooltip(header: string, rows: ChartTooltipRow[], options: ChartTooltipOptions = {}): string {
  const total = options.total == null
    ? ''
    : `<span style="font-weight:600;color:var(--ui-text-highlighted)">${escapeChartTooltipHtml(options.total)}</span>`
  const previousLabel = options.previousLabel ?? 'Previous period'
  return `<div style="display:grid;gap:4px;min-width:140px;font-size:12px;line-height:16px;font-variant-numeric:tabular-nums">`
    + `<div style="display:flex;justify-content:space-between;gap:12px;color:var(--ui-text-muted)"><span>${escapeChartTooltipHtml(header)}</span>${total}</div>`
    + `<div style="display:grid;grid-template-columns:12px auto minmax(0,1fr);align-items:center;column-gap:6px;row-gap:2px">${rows.map(row => renderRow(row, previousLabel)).join('')}</div>`
    + `</div>`
}
