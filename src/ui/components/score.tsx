import type { ReactNode } from 'react'
import { METRIC_THRESHOLDS } from '../../analysis/thresholds.ts'
import type { Device, Metric } from '../../types.ts'
import { cn } from '@/lib/utils.ts'
import { formatMetric, formatScore, metricRating, RATING_LABELS, scoreRating, type Rating } from '../format.ts'

export const RATING_TEXT: Record<Rating, string> = {
  good: 'text-score-good',
  average: 'text-score-average',
  poor: 'text-score-poor',
  none: 'text-muted-foreground',
}

export function RatingIcon({ rating }: { rating: Rating }) {
  return (
    <svg className={cn('size-2 shrink-0 fill-current', RATING_TEXT[rating])} viewBox="0 0 10 10" aria-hidden="true">
      {rating === 'good' && <circle cx="5" cy="5" r="5" />}
      {rating === 'average' && <rect x="0.5" y="0.5" width="9" height="9" />}
      {rating === 'poor' && <path d="M5 0 10 10H0Z" />}
      {rating === 'none' && <rect x="1" y="4" width="8" height="2" />}
    </svg>
  )
}

export function ScoreRing({ score, label, size = 64, tag }: { score: number | null | undefined, label?: string, size?: number, tag?: ReactNode }) {
  const rating = scoreRating(score)
  const stroke = Math.max(3, Math.round(size / 14))
  const radius = (size - stroke) / 2
  const circumference = 2 * Math.PI * radius
  const fill = score === null || score === undefined ? 0 : Math.max(0, Math.min(1, score))
  const text = formatScore(score)
  const description = `${label ? `${label}: ` : ''}${text === '—' ? 'not measured' : `${text} of 100, ${RATING_LABELS[rating]}`}`
  return (
    <figure className="m-0 flex flex-col items-center gap-2" role="img" aria-label={description} title={description}>
      <span className={cn('relative inline-flex items-center justify-center', RATING_TEXT[rating])} style={{ width: size, height: size }}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
          <circle className="stroke-muted" cx={size / 2} cy={size / 2} r={radius} strokeWidth={stroke} fill="none" />
          {fill > 0 && (
            <circle
              className="stroke-current"
              cx={size / 2}
              cy={size / 2}
              r={radius}
              strokeWidth={stroke}
              fill="none"
              strokeLinecap="round"
              strokeDasharray={`${fill * circumference} ${circumference}`}
              transform={`rotate(-90 ${size / 2} ${size / 2})`}
            />
          )}
        </svg>
        <span className="absolute text-lg font-semibold tabular-nums" aria-hidden="true">{text}</span>
      </span>
      {label && <figcaption className="flex items-center gap-1.5 text-xs text-muted-foreground"><span aria-hidden="true">{label}</span>{tag}</figcaption>}
    </figure>
  )
}

export function Score({ score, label }: { score: number | null | undefined, label?: string }) {
  const rating = scoreRating(score)
  return (
    <span className={cn('inline-flex items-center justify-end gap-1.5 tabular-nums', RATING_TEXT[rating])} title={label ? `${label}: ${RATING_LABELS[rating]}` : RATING_LABELS[rating]}>
      <RatingIcon rating={rating} />
      <span>{formatScore(score)}</span>
    </span>
  )
}

export function MetricValue({ metric, value, device, icon = true }: { metric: Metric, value: number | null | undefined, device: Device, icon?: boolean }) {
  const rating = metricRating(metric, value, device)
  const { good, poor } = METRIC_THRESHOLDS[device][metric]
  const hint = `${RATING_LABELS[rating]} (good ≤ ${formatMetric(metric, good)}, poor > ${formatMetric(metric, poor)})`
  return (
    <span className={cn('inline-flex items-center gap-1.5 tabular-nums', rating === 'none' ? 'text-muted-foreground' : icon ? 'text-foreground' : RATING_TEXT[rating])} title={hint}>
      {icon && rating !== 'none' && <RatingIcon rating={rating} />}
      <span>{formatMetric(metric, value)}</span>
      <span className="sr-only">{`, ${RATING_LABELS[rating]}`}</span>
    </span>
  )
}
