import type { CategoryId } from '../src/shared/protocol'

/** One spark of the Unlighthouse mark, as an SVG path in a 256 viewBox. */
export function sparkPath(cx: number, cy: number, rx: number, ry: number): string {
  const dx = Math.round(rx * 0.14)
  const dy = Math.round(ry * 0.15)
  return `M ${cx} ${cy - ry} Q ${cx + dx} ${cy - dy} ${cx + rx} ${cy} Q ${cx + dx} ${cy + dy} ${cx} ${cy + ry} Q ${cx - dx} ${cy + dy} ${cx - rx} ${cy} Q ${cx - dx} ${cy - dy} ${cx} ${cy - ry} Z`
}

export type SparkRole = 'anchor' | 'cyan' | 'emerald' | 'amber' | 'coral'

/** The registered category to spark mapping from the dashboard (`packages/ui/app/utils/brand-spark.ts`). */
export const CATEGORY_SPARKS: Record<CategoryId, SparkRole> = {
  'performance': 'emerald',
  'accessibility': 'cyan',
  'best-practices': 'amber',
  'seo': 'coral',
  'agentic-browsing': 'anchor',
}
