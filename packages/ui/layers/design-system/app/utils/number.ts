/**
 * Calculate percentage change between two values.
 * Returns 0 if prev is 0 (avoids division by zero).
 *
 * Not clamped: a clamp here read 2 → 60 clicks as "+999%", and it hid the
 * change from UiTrend, whose own clamp shows "10x+" above 999 with the exact
 * value in its title. Clamping is presentation, so it stays in UiTrend.
 */
export function percentChange(current: number, prev: number): number {
  if (!prev)
    return 0
  // Divide by the size of the base, so a rise from -10 to -5 reads as +50%,
  // not -50%. Signed series (the desktop-minus-mobile gap) have negative bases.
  return Math.round(((current - prev) / Math.abs(prev)) * 100) || 0
}

/**
 * Clamp a number between min and max values:
 *
 * @example clamp(-5, 1, 5) // 1
 * @example clamp(10, 1, 5) // 5
 *
 * Or clamp an index to valid array indices:
 *
 * @example clamp(-5, [1, 2, 3, 4, 5]) // 0
 * @example clamp(10, [1, 2, 3, 4, 5]) // 4
 */
export function clamp(value: number, arr: readonly unknown[]): number
export function clamp(value: number, min: number, max: number): number
export function clamp(value: number, a: number | readonly unknown[], b?: number): number {
  if (isReadonlyArray(a))
    return Math.min(Math.max(value, 0), a.length - 1)
  const min = a
  const max = b ?? min
  return Math.min(Math.max(value, min), max)
}

function isReadonlyArray(value: number | readonly unknown[]): value is readonly unknown[] {
  return Array.isArray(value)
}

/**
 * Whole-number percentages of `values` that sum to exactly 100 (largest
 * remainder). Rounding each share on its own made a column read 99% or 101%.
 * All zero (or empty) gives all zero.
 */
export function roundedShares(values: readonly number[]): number[] {
  const total = values.reduce((sum, v) => sum + Math.max(0, v), 0)
  if (total <= 0)
    return values.map(() => 0)
  const exact = values.map(v => Math.max(0, v) / total * 100)
  const floors = exact.map(Math.floor)
  let left = 100 - floors.reduce((sum, v) => sum + v, 0)
  const order = exact.map((v, i) => ({ i, frac: v - floors[i]! })).sort((a, b) => b.frac - a.frac || a.i - b.i)
  for (const { i } of order) {
    if (left <= 0)
      break
    floors[i]!++
    left--
  }
  return floors
}

/**
 * A rounded share as a label. A non-zero slice never reads "0%", and a slice
 * beside other non-zero slices never reads "100%".
 */
export function roundedShareLabel(rounded: number, value: number, othersNonZero: boolean): string {
  if (value > 0 && rounded === 0)
    return '<1%'
  if (rounded === 100 && othersNonZero)
    return '>99%'
  return `${rounded}%`
}
