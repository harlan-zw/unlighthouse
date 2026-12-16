import { describe, expect, it, vi } from 'vitest'
import { chooseRoutes } from '../src/html-routes.ts'

const origin = 'https://example.com'
const html = '<nav><a href="/about">Team</a><a href="/docs">Docs</a><a href="/pricing">Plans</a></nav>'
const request = (...names: string[]) => vi.fn(async () => names.map(filename => ({ filename, status: 'modified' })))
describe('automatic route selection', () => {
  it('keeps the homepage and prioritises changed files above stable links', async () => {
    const files = request('app.vue', 'app/pages/satori/default.vue', 'pages/[slug].vue', 'components/Form.vue')
    expect(await chooseRoutes({
      html,
      origin,
      pull: 8,
      request: files,
    })).toEqual(['/', '/satori/default', '/pricing'])
    expect(files).toHaveBeenCalledWith('/pulls/8/files?per_page=100')
  })
  it('resolves static page conventions and keeps the exact linked slash', async () => {
    const files = request('src/pages/about/index.astro', 'src/app/docs/page.tsx', 'pages/third.vue')
    expect(await chooseRoutes({
      html: '<a href="/about/">',
      origin,
      pull: 9,
      request: files,
    })).toEqual(['/', '/about/', '/docs'])
  })
  it('ignores scripts, external links, queries, duplicates, downloads and action endpoints', async () => {
    const links = [
      '//elsewhere.test/pricing',
      '/api/reset',
      '/logout',
      '/admin/users',
      '/.env',
      '/docs?ref=1',
      '/file.pdf',
      '/x/../b',
      '/a#hash',
      '/a',
      `${origin}/b/`,
    ]
    const markup = `<script>"<a href=/pricing>"</script><a href="/file" download>${links.map(path => `<a href="${path}">link</a>`).join('')}`
    expect(await chooseRoutes({ html: markup, origin })).toEqual(['/', '/a', '/b/'])
    expect(await chooseRoutes({ html: '<base href="https://other.org/"><a href="/pricing">', origin })).toEqual(['/'])
  })
  it('keeps explicit overrides exact without discovery and falls back if file hints are unavailable', async () => {
    const files = vi.fn().mockRejectedValue(new Error('Unavailable'))
    expect(await chooseRoutes({
      html,
      origin,
      paths: '/blog,/',
      request: files,
      pull: 2,
    })).toEqual(['/blog', '/'])
    expect(files).not.toHaveBeenCalled()
    expect(await chooseRoutes({
      html,
      origin,
      request: files,
      pull: 2,
    })).toEqual(['/', '/pricing', '/docs'])
    expect(await chooseRoutes({ html: '', origin })).toEqual(['/'])
  })
})

it('rechecks a reverted page using only this project’s bot history', async () => {
  const saved = Buffer.from(JSON.stringify({
    run: '8',
    rows: [
      ['/satori/default', 'title'],
    ],
  })).toString('base64')
  const bot = { login: 'github-actions[bot]', type: 'Bot' }
  const body = `<!-- unlighthouse:preview:shop:${saved} -->`
  const read = (user: typeof bot) => async (path: string) => path.startsWith('/issues/')
    ? [
        { user, body },
      ]
    : []
  const options = {
    html: '',
    origin,
    pull: 8,
    project: 'shop',
    request: read(bot),
  }
  expect(await chooseRoutes(options)).toEqual(['/', '/satori/default'])
  expect(await chooseRoutes({ ...options, project: 'other' })).toEqual(['/'])
  expect(await chooseRoutes({
    ...options,
    request: read({ ...bot, type: 'User' }),
  })).toEqual(['/'])
})

it('keeps a previously reported path exact even with a different linked slash', async () => {
  const saved = Buffer.from(JSON.stringify({
    run: '8',
    rows: [
      ['/pricing', 'title'],
    ],
  })).toString('base64')
  const user = { login: 'github-actions[bot]', type: 'Bot' }
  const body = `<!-- unlighthouse:preview:shop:${saved} -->`
  const paths = await chooseRoutes({
    origin,
    html: '<a href="/pricing/">',
    project: 'shop',
    pull: 9,
    request: async path => path.startsWith('/issues/')
      ? [
          { user, body },
        ]
      : [
          { filename: 'pages/pricing.vue', status: 'modified' },
        ],
  })
  expect(paths).toEqual(['/', '/pricing'])
})

it('skips SSR links when sampling a build and preserves explicit paths', async () => {
  const options = {
    origin,
    html: '<a href="/docs"><a href="/intro"><a href="/tools"><a href="/releases">',
    built: async (path: string) => ['/tools', '/releases'].includes(path),
  }
  expect(await chooseRoutes(options)).toEqual(['/', '/tools', '/releases'])
  expect(await chooseRoutes({ ...options, paths: '/docs' })).toEqual(['/docs'])
})
