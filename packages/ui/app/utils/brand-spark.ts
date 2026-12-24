import type { Category } from '@unlighthouse/contracts'

export type SparkRole = 'anchor' | 'cyan' | 'emerald' | 'amber' | 'coral'

export function sparkPath(cx: number, cy: number, rx: number, ry: number): string {
  const dx = Math.round(rx * 0.14)
  const dy = Math.round(ry * 0.15)
  return `M ${cx} ${cy - ry} Q ${cx + dx} ${cy - dy} ${cx + rx} ${cy} Q ${cx + dx} ${cy + dy} ${cx} ${cy + ry} Q ${cx - dx} ${cy + dy} ${cx - rx} ${cy} Q ${cx - dx} ${cy - dy} ${cx} ${cy - ry} Z`
}

export const CATEGORY_SPARKS: Record<Category, SparkRole> = {
  'performance': 'emerald',
  'accessibility': 'cyan',
  'best-practices': 'amber',
  'seo': 'coral',
  'agentic-browsing': 'anchor',
}

/** Left to right order of the sparks, shared by the brand mark and every score mark. */
export const SPARK_ORDER = [
  'agentic-browsing',
  'accessibility',
  'performance',
  'best-practices',
  'seo',
] as const satisfies readonly Category[]

export const CATEGORY_LABELS: Record<Category, string> = {
  'agentic-browsing': 'Agentic Browsing',
  'accessibility': 'Accessibility',
  'performance': 'Performance',
  'best-practices': 'Best Practices',
  'seo': 'SEO',
}

/** Sort anything keyed by category into the order of the sparks. Unknown keys go last. */
export function inSparkOrder<T extends { id: string }>(items: readonly T[]): T[] {
  const rank = (id: string) => {
    const index = (SPARK_ORDER as readonly string[]).indexOf(id)
    return index === -1
      ? SPARK_ORDER.length
      : index
  }
  return [...items].sort((a, b) => rank(a.id) - rank(b.id))
}

export type CategoryScores = Partial<Record<Category, number | null>>

export interface ScoreSpark {
  category: Category
  role: SparkRole
  /** Horizontal centre in the 256 unit box. */
  cx: number
  d: string
}

/**
 * The brand mark drawn from 0 to 1 scores. Each spark scales linearly from its
 * centre, so a perfect site draws the logo. A category without a score has no
 * spark, because missing is not zero.
 */
export function scoreSparks(scores: CategoryScores): ScoreSpark[] {
  return SPARK_ORDER.flatMap((category, index) => {
    const score = scores[category]
    if (score == null)
      return []
    const scale = Math.min(1, Math.max(0, score))
    const cx = 76 + index * 26
    return [
      {
        category,
        role: CATEGORY_SPARKS[category],
        cx,
        d: sparkPath(cx, 128, 54 * scale, 98 * scale),
      },
    ]
  })
}

/** Text equivalent of a score mark, such as "Performance 61, SEO 90". */
export function scoresLabel(scores: CategoryScores): string {
  const parts = SPARK_ORDER.flatMap(category => scores[category] == null
    ? []
    : [`${CATEGORY_LABELS[category]} ${Math.round(scores[category]! * 100)}`])
  return parts.join(', ') || 'No scores yet'
}

const TAB_TO_CATEGORY: Record<string, Category> = {
  'Performance metrics': 'performance',
  'cwv': 'performance',
  'Accessibility': 'accessibility',
  'a11y-quick-wins': 'accessibility',
  'SEO': 'seo',
  'seo-basics': 'seo',
  'Best Practices': 'best-practices',
  'best-practices': 'best-practices',
  'Agentic Browsing': 'agentic-browsing',
  'agentic-browsing': 'agentic-browsing',
}

export function categorySparkForKey(key: string): SparkRole | null {
  return Object.hasOwn(CATEGORY_SPARKS, key)
    ? CATEGORY_SPARKS[key as Category]
    : null
}

export function categorySparkForTab(labelOrPath: string): Category | null {
  if (Object.hasOwn(TAB_TO_CATEGORY, labelOrPath))
    return TAB_TO_CATEGORY[labelOrPath]!
  const withoutQuery = labelOrPath.split('?')[0] ?? ''
  const packMatch = withoutQuery.match(/(?:^|\/)packs\/([^/]+)\/?$/)
  const segment = packMatch?.[1]
  if (segment && Object.hasOwn(TAB_TO_CATEGORY, segment))
    return TAB_TO_CATEGORY[segment]!
  return null
}
