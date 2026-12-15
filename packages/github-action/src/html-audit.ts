import type { Page } from './html.ts'
import { createRiplhAuditor } from '@unlighthouse/core/auditors/riplh'
import { readPreview } from './html-preview.ts'
import { categories, checks, keys, mapChecks } from './html-report.ts'

export async function auditPreview(origin: string, paths: string[]) {
  return auditPages(paths, path => readPreview(origin, path))
}

export async function auditPages(paths: string[], read: (path: string) => Promise<{ html: string | undefined } | { reason: string }>) {
  // Never fetch live assets when checking prerendered HTML. Each audit receives
  // just its own page, even when the document refers to another selected route.
  const pages: Page[] = []
  const unavailable: string[] = []
  for (const path of paths) {
    const result = await read(path)
    const html = 'html' in result
      ? result.html
      : undefined
    if ('reason' in result)
      unavailable.push(`- \`${path}\` · ${result.reason}`)
    if (html === undefined) {
      pages.push({
        path,
        ...mapChecks(() => null),
      })
      continue
    }
    const url = `https://unlighthouse.invalid${path}`
    const auditor = createRiplhAuditor({
      layer: 'static',
      fetch: async input => String(input) === url
        ? new Response(html, {
            headers: { 'content-type': 'text/html; charset=utf-8' },
          })
        : new Response(null, { status: 404 }),
    })
    try {
      const { audits } = await auditor.audit(url, undefined, {
        device: 'mobile',
        lighthouseFlags: {
          onlyCategories: Object.keys(categories),
        },
      })
      const values = mapChecks((key) => {
        const audit = audits[checks[key].audit]
        if (audit?.scoreDisplayMode === 'notApplicable')
          return 'notApplicable' as const
        if (audit?.score !== 0 && audit?.score !== 1)
          return null
        return audit.score === 1
      })
      pages.push({ path, ...values })
    }
    finally {
      await auditor.close?.()
    }
  }

  return { pages, unavailable }
}

export async function measureBase(comparison: { origin: string, base: string }, paths: string[]) {
  const { pages } = await auditPreview(comparison.origin, paths)
  if (pages.every(page => keys.every(key => page[key] === null)))
    return null
  return { revision: comparison.base, pages }
}
