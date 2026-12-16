import type { Request } from './html-github.ts'
import { SAXParser } from 'parse5-sax-parser'
import { findComment, readHistory } from './html-history.ts'
import { isRoute } from './html-report.ts'
import { parsePaths } from './html.ts'

const priority = [
  '/pricing',
  '/docs',
  '/features',
  '/blog',
  '/about',
]
const excluded = /(?:^|\/)(?:api|admin|auth|account|cart|checkout|dashboard|logout|log-out|signout|sign-out|unsubscribe|delete|remove|reset|private|internal)(?:\/|$)/i

// Only sample simple page paths. Never replay queries, asset URLs or action links.
function sampleable(path: string) {
  return path.length <= 160 && isRoute(path) && !/\.|\/_/.test(path) && !excluded.test(path)
}

function homepageLinks(html: string, origin: string) {
  const parser = new SAXParser()
  const links = new Set<string>()
  let customBase = false
  parser.on('startTag', ({ tagName, attrs }) => {
    if (tagName === 'base' && attrs.some(attr => attr.name === 'href'))
      customBase = true
    if (tagName !== 'a' || links.size >= 200 || attrs.some(attr => attr.name === 'download'))
      return
    const href = attrs.find(attr => attr.name === 'href')?.value.split('#')[0]
    if (!href || href.startsWith('//') || /[?%\\\s]|(?:^|\/)\.{1,2}(?:\/|$)/.test(href))
      return
    const url = URL.parse(href, origin)
    if (url?.origin === origin && !url.username && !url.password && sampleable(url.pathname))
      links.add(url.pathname)
  })
  parser.end(html)
  return customBase
    ? []
    : [...links]
}

function pagePath(file: string) {
  const page = /^(?:(?:src|app)\/)?pages\/(.+)\.(?:vue|astro|tsx?|jsx?|mdx?)$/.exec(file)?.[1]
  const next = /^(?:src\/)?app\/(.+)\/page\.(?:tsx?|jsx?|mdx?)$/.exec(file)?.[1]
  const route = page?.replace(/\/index$/, '') ?? next
  if (!route || route === 'index' || !sampleable(`/${route}`))
    return
  return `/${route}`
}

interface Options {
  built?: (path: string) => Promise<boolean>
  paths?: string
  origin: string
  html: string
  pull?: number
  project?: string
  request?: Request
}

async function changedPages({ request, pull }: Options) {
  if (!request || !pull)
    return []
  try {
    const files = await request(`/pulls/${pull}/files?per_page=100`) as Array<{ filename: string, status: string }>
    if (files.length === 100)
      console.warn('::notice::Route selection uses the first 100 changed files.')
    return files.filter(file => file.status === 'modified').map(file => pagePath(file.filename)).filter((path): path is string => !!path)
  }
  catch {
    console.warn('::notice::Could not read changed files. Using homepage links.')
    return []
  }
}

async function trackedPages({ pull, project, request }: Options) {
  if (!pull || !project || !request)
    return []
  try {
    const previous = await findComment({ number: pull, project }, request)
    return previous
      ? readHistory(previous, project).rows.map(([path]) => path).filter(sampleable)
      : []
  }
  catch {
    console.warn('::notice::Could not read the previous Unlighthouse comment. Using file and navigation hints.')
    return []
  }
}

export async function chooseRoutes(options: Options) {
  if (options.paths && options.paths !== 'auto')
    return parsePaths(options.paths)
  const links = homepageLinks(options.html, options.origin)
  const [changed, tracked] = await Promise.all([
    changedPages(options),
    trackedPages(options),
  ])
  const exact = new Map(tracked.map(path => [
    path.replace(/\/$/, ''),
    path,
  ]))
  const picked = new Map([
    ['/', '/'],
  ])
  for (const candidate of [
    ...changed,
    ...tracked,
    ...priority.filter(p => links.includes(p) || links.includes(`${p}/`)),
    ...links,
  ]) {
    const key = candidate.replace(/\/$/, '') || '/'
    if (!picked.has(key)) {
      const path = exact.get(key) ?? (links.includes(`${key}/`)
        ? `${key}/`
        : candidate)
      if (!options.built || await options.built(path))
        picked.set(key, path)
    }
    if (picked.size === 3)
      break
  }
  return [
    ...picked.values(),
  ]
}
