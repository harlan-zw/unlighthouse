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
