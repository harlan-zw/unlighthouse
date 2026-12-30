import type { UnlighthouseRouteReport } from '@unlighthouse/contracts'
import type { ReportWithLighthouse } from './types'
import { hasLighthouseReport } from './types'

function escapeValueForCsv(value: string | number | boolean): string {
  if (typeof value === 'number' || typeof value === 'boolean')
    return String(value)
  return `"${value.replace(/"/g, '""')}"`
}

export function csvSimpleFormat(reports: ReportWithLighthouse[]): { headers: string[], body: Array<Array<string | number | boolean>> } {
  const categoryColumns = new Map<string, string>()
  for (const { report } of reports) {
    for (const category of report.categories) {
      if (!categoryColumns.has(category.key))
        categoryColumns.set(category.key, category.title)
    }
  }
  const headers = [
    'URL',
    'Score',
    ...categoryColumns.values(),
  ]

  const body = reports
    .map(({ report, route }) => {
      const categories = new Map(report.categories.map(category => [category.key, category]))
      // map to the format
      return [
        route.path,
        Math.round(report.score * 100),
        // list all top level scores (performance, accessibility, etc)
        ...Array.from(categoryColumns.keys(), (key) => {
          const category = categories.get(key)
          return category
            ? Math.round((category.score ?? 0) * 100)
            : ''
        }),
      ]
        .map(escapeValueForCsv)
    })

  return {
    headers,
    body,
  }
}

// D-029: append the device column last so the existing
// `URL,Score,<categories>[,<expanded columns>]` prefix is preserved for
// callers parsing positional indices. Mutates `headers` + `body` in place
// — both `reportCSVSimple` and `reportCSVExpanded` call this after their
// own column work, keeping device as the rightmost column.
export function appendDeviceColumn(
  headers: string[],
  body: Array<Array<string | number | boolean>>,
  reports: Array<{ device?: string }>,
): void {
  headers.push('Device')
  reports.forEach((r, i) => {
    if (!body[i])
      return
    body[i].push(escapeValueForCsv(r.device ?? ''))
  })
}

export function reportCSVSimple(reports: UnlighthouseRouteReport[]): string {
  const filtered = reports.filter(hasLighthouseReport)
  const { headers, body } = csvSimpleFormat(filtered)
  appendDeviceColumn(headers, body, filtered)
  return [
    headers.join(','),
    ...body.map(row => row.join(',')),
  ]
    .flat()
    .join('\n')
}
