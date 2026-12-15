import { createRiplhAuditor } from '@unlighthouse/core/auditors/riplh'
import { readPreview } from './html-preview.ts'

export async function auditPreview(origin: string, paths: string[]) {
  return auditPages(paths, path => readPreview(origin, path))
}

export async function auditPages(paths: string[], read: (path: string) => Promise<{ html: string | undefined } | { reason: string }>) {
  // Never fetch live assets when checking prerendered HTML. Each audit receives
  // just its own page, even when the document refers to another selected route.
  const pages = []
  const unavailable: string[] = []
  for (const path of paths) {
    const result = await read(path)
    const html = 'html' in result
      ? result.html
      : undefined
    if ('reason' in result)
      unavailable.push(`- \`${path}\` · ${result.reason}`)
    if (html === undefined) {
      pages.push({ path, title: null, description: null })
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
          onlyCategories: ['accessibility', 'seo'],
        },
      })
      const passed = (id: string) => {
        const score = audits[id]?.score
        return score === 1 || score === 0
          ? score === 1
          : null
      }
      pages.push({
        path,
        title: passed('document-title'),
        description: passed('meta-description'),
      })
    }
    finally {
      await auditor.close?.()
    }
  }

  return { pages, unavailable }
}

export async function measureBase(comparison: { origin: string, base: string }, paths: string[]) {
  const { pages, unavailable } = await auditPreview(comparison.origin, paths)
  if (unavailable.length || pages.some(page => page.title === null || page.description === null))
    return null
  return { revision: comparison.base, pages }
}
