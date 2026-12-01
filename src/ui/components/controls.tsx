import { InboxIcon, Loader2Icon, MonitorIcon, SmartphoneIcon, TriangleAlertIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import type { Device, PageStatus, ScanStatus, Severity } from '../../types.ts'
import { ApiError } from '../api.ts'
import { Badge } from '@/components/ui/badge.tsx'
import { Button } from '@/components/ui/button.tsx'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select.tsx'
import { Skeleton as SkeletonBlock } from '@/components/ui/skeleton.tsx'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group.tsx'
import { cn } from '@/lib/utils.ts'

export type Tone = 'good' | 'average' | 'poor' | 'neutral' | 'info' | 'accent'

const TONES: Record<Tone, string> = {
  good: 'text-score-good',
  average: 'text-score-average',
  poor: 'text-score-poor',
  neutral: 'text-muted-foreground',
  info: 'text-foreground',
  accent: 'text-foreground',
}

export function StatusPill({ tone = 'neutral', children, title, pulse }: { tone?: Tone, children: ReactNode, title?: string, pulse?: boolean }) {
  return (
    <Badge variant="outline" className={cn('gap-1.5 font-normal', TONES[tone])} title={title}>
      <span className={cn('size-1.5 rounded-full bg-current', pulse && 'animate-pulse')} aria-hidden="true" />
      {children}
    </Badge>
  )
}

const SCAN_TONES: Record<ScanStatus, Tone> = {
  queued: 'neutral',
  discovering: 'info',
  auditing: 'info',
  done: 'good',
  cancelled: 'neutral',
  failed: 'poor',
}

const PAGE_TONES: Record<PageStatus, Tone> = {
  queued: 'neutral',
  running: 'info',
  done: 'good',
  failed: 'poor',
  skipped: 'neutral',
}

export function isActive(status: ScanStatus): boolean {
  return status === 'queued' || status === 'discovering' || status === 'auditing'
}

const SCAN_PILLS: Record<ScanStatus, { tone: Tone, label: string }> = {
  queued: { tone: 'neutral', label: 'Queued' },
  discovering: { tone: 'accent', label: 'Scanning' },
  auditing: { tone: 'accent', label: 'Scanning' },
  done: { tone: 'good', label: 'Finished' },
  cancelled: { tone: 'neutral', label: 'Cancelled' },
  failed: { tone: 'poor', label: 'Failed' },
}

export function ScanPill({ status }: { status: ScanStatus }) {
  const { tone, label } = SCAN_PILLS[status]
  return <StatusPill tone={tone} pulse={status === 'discovering' || status === 'auditing'}>{label}</StatusPill>
}

export function StatusBadge({ status }: { status: ScanStatus | PageStatus }) {
  const tone = status in SCAN_TONES ? SCAN_TONES[status as ScanStatus] : PAGE_TONES[status as PageStatus]
  const pulse = status === 'discovering' || status === 'auditing' || status === 'running'
  return <StatusPill tone={tone} pulse={pulse}>{status}</StatusPill>
}

export function SeverityBadge({ severity }: { severity: Severity }) {
  return <StatusPill tone={severity === 'fail' ? 'poor' : 'average'}>{severity === 'fail' ? 'Fail' : 'Warn'}</StatusPill>
}

export function DeviceToggle<T extends Device | 'all'>({ value, devices, onChange, includeAll }: { value: T, devices: Device[], onChange: (device: T) => void, includeAll?: boolean }) {
  const options: Array<{ value: T, label: string }> = []
  if (includeAll)
    options.push({ value: 'all' as T, label: 'All' })
  for (const device of devices)
    options.push({ value: device as T, label: device === 'mobile' ? 'Mobile' : 'Desktop' })
  return (
    <ToggleGroup
      variant="outline"
      size="sm"
      spacing={0}
      aria-label="Device"
      value={[value]}
      onValueChange={(next) => {
        const picked = options.find(option => option.value === next[0])
        if (picked)
          onChange(picked.value)
      }}
    >
      {options.map(option => (
        <ToggleGroupItem key={option.value} value={option.value} aria-label={option.label} title={option.label}>
          {option.value === 'mobile' && <SmartphoneIcon />}
          {option.value === 'desktop' && <MonitorIcon />}
          <span className={option.value === 'all' ? undefined : 'max-sm:sr-only'}>{option.label}</span>
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}

const ALL = '__all__'

export interface SelectOption {
  value: string
  label: string
}

export function FilterSelect({ label, value, options, onChange, placeholder, mono, disabled, className }: { label: string, value: string, options: SelectOption[], onChange: (value: string) => void, placeholder: string, mono?: boolean, disabled?: boolean, className?: string }) {
  const known = value === '' || options.some(option => option.value === value)
  const items = [{ value: ALL, label: placeholder }, ...(known ? [] : [{ value, label: value }]), ...options]
  return (
    <Select
      items={items}
      value={value || ALL}
      onValueChange={next => onChange(next === null || next === ALL ? '' : next)}
      disabled={disabled ?? false}
    >
      <SelectTrigger size="sm" aria-label={label} className={cn('max-w-64', value && 'border-foreground/30', mono && 'font-mono text-xs', className)}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent alignItemWithTrigger={false} align="start">
        {items.map(item => (
          <SelectItem key={item.value} value={item.value} className={cn(mono && item.value !== ALL && 'font-mono text-xs')}>{item.label}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

export function EmptyState({ title, children, action, compact }: { title: string, children?: ReactNode, action?: ReactNode, compact?: boolean }) {
  return (
    <div className={cn('flex flex-col items-center justify-center gap-2 px-6 text-center', compact ? 'py-10' : 'py-20')}>
      <InboxIcon className="size-5 text-muted-foreground" aria-hidden="true" />
      <p className="text-sm font-medium">{title}</p>
      {children && <div className="max-w-md text-sm text-muted-foreground break-words">{children}</div>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  )
}

export function ErrorState({ error, onRetry, compact }: { error: Error, onRetry?: () => void, compact?: boolean }) {
  const code = error instanceof ApiError ? error.code : null
  const title = code === 'NOT_FOUND' ? 'Not found' : code === 'UNAUTHORIZED' || code === 'FORBIDDEN' ? 'Not allowed' : 'Something went wrong'
  return (
    <div className={cn('flex flex-col items-center justify-center gap-2 px-6 text-center', compact ? 'py-10' : 'py-20')} role="alert">
      <TriangleAlertIcon className="size-5 text-score-poor" aria-hidden="true" />
      <p className="text-sm font-medium">{title}</p>
      <div className="flex max-w-md flex-col items-center gap-2 text-sm text-muted-foreground break-words">
        {error.message}
        {code && <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">{code}</code>}
      </div>
      {onRetry && <Button variant="outline" size="sm" className="mt-2" onClick={onRetry}>Try again</Button>}
    </div>
  )
}

export function Skeleton({ lines = 3, height }: { lines?: number, height?: number }) {
  return (
    <div className="flex flex-col gap-2" aria-busy="true" aria-label="Loading">
      {Array.from({ length: lines }, (_, i) => (
        <SkeletonBlock key={i} style={height ? { height } : { width: `${92 - ((i * 17) % 40)}%`, height: 14 }} />
      ))}
    </div>
  )
}

export function Spinner({ label = 'Loading' }: { label?: string }) {
  return <Loader2Icon className="size-4 animate-spin text-muted-foreground" role="status" aria-label={label} />
}
