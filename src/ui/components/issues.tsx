import type { ScanSummary } from '../../analysis/summary.ts'
import type { TemplateCount } from '../../contracts.ts'
import type { Category, Issue, Severity } from '../../types.ts'
import { Badge } from '@/components/ui/badge.tsx'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip.tsx'
import { cn } from '@/lib/utils.ts'
import { CATEGORY_LABELS, reliabilityText } from '../format.ts'

const SEVERITY: Record<Severity, { label: string, bars: [string, string, string] }> = {
  fail: { label: 'High', bars: ['fill-severity-high', 'fill-severity-high', 'fill-severity-high'] },
  warn: { label: 'Medium', bars: ['fill-severity-medium', 'fill-severity-medium', 'fill-muted-foreground/30'] },
}

export function severityLabel(severity: Severity): string {
  return SEVERITY[severity].label
}

export function SeverityIcon({ severity }: { severity: Severity }) {
  const { label, bars } = SEVERITY[severity]
  return (
    <svg className="size-4 shrink-0" viewBox="0 0 16 16" role="img" aria-label={`${label} severity`}>
      <rect x="1" y="9" width="3" height="5" rx="1" className={bars[0]} />
      <rect x="6.5" y="5" width="3" height="9" rx="1" className={bars[1]} />
      <rect x="12" y="1" width="3" height="13" rx="1" className={bars[2]} />
    </svg>
  )
}

export function CategoryPill({ category }: { category: Category | null }) {
  return <Badge variant="outline" className="font-normal text-muted-foreground">{category ? CATEGORY_LABELS[category] : '—'}</Badge>
}

export function TemplateTag({ children, className }: { children: string, className?: string }) {
  return (
    <Badge variant="secondary" className={cn('max-w-56 justify-start rounded-md font-mono text-[11px] font-normal', className)} title={children}>
      <span className="truncate">{children}</span>
    </Badge>
  )
}

export const LAB_TITLE = 'Lab score, measured locally under parallel load'

export function LabTag({ summary }: { summary: ScanSummary | undefined }) {
  const lines = [LAB_TITLE, ...(summary?.warnings.map(reliabilityText) ?? [])]
  return (
    <Tooltip>
      <TooltipTrigger
        render={<span tabIndex={0} aria-label={lines.join('. ')} />}
        className="cursor-help rounded-sm border px-1 text-[11px] leading-4 font-normal text-muted-foreground"
      >
        lab
      </TooltipTrigger>
      <TooltipContent className="flex-col items-start">
        {lines.map(line => <span key={line}>{line}</span>)}
      </TooltipContent>
    </Tooltip>
  )
}

export function itemSummary(issue: Issue): string {
  const top = issue.topItems[0]
  const label = top ? (top.label ?? top.key) : null
  if (issue.items === 0)
    return ''
  if (issue.items === 1)
    return label ?? '1 element'
  return label ? `${label} · ${issue.items - 1} more` : `${issue.items} elements`
}

export function coversAll(names: string[], templates: TemplateCount[] | undefined): boolean {
  const audited = templates?.filter(t => t.audited > 0) ?? []
  return names.length > 1 && audited.length > 0 && audited.every(t => names.includes(t.template))
}

export function firstTemplate(issue: Issue, templates: TemplateCount[] | undefined): string {
  if (coversAll(issue.templates, templates))
    return 'all templates'
  const rank = (name: string) => {
    const index = templates?.findIndex(t => t.template === name) ?? -1
    return index < 0 ? Number.MAX_SAFE_INTEGER : index
  }
  return issue.templates.toSorted((a, b) => rank(a) - rank(b))[0] ?? 'all templates'
}
