import { describe, expect, it } from 'vitest'
import { updateComment } from '../src/comment.ts'
import { compareHtml } from '../src/html.ts'
import { passingPage } from './html-fixture'

const good = { ...passingPage, path: '/pricing' }
const missing = { ...good, description: false }
const context = {
  repository: 'example/docs',
  number: 42,
  sha: 'a'.repeat(40),
  run: '234',
}
const current = {
  state: 'open',
  head: { sha: context.sha },
}
const bot = { login: 'github-actions[bot]', type: 'Bot' }
function report(pages: Parameters<typeof compareHtml>[0] = [good], base: Parameters<typeof compareHtml>[0] = [good]) {
  return JSON.stringify(compareHtml(pages, { pages: base }).report)
}

function github(comments: unknown[] = [], pull = current) {
  const writes: { path: string, method: string, body: string }[] = []
  const request = async (path: string, method = 'GET', body = '') => {
    if (method !== 'GET') {
      writes.push({ path, method, body })
      return {}
    }
    if (path === '/pulls/42')
      return pull
    return comments.slice(path.endsWith('&page=2')
      ? 100
      : 0, path.endsWith('&page=2')
      ? 200
      : 100)
  }
  return { writes, request }
}

async function post(input: string, comments: unknown[] = []) {
  const { writes, request } = github(comments)
  await updateComment(context, input, request)
  return writes
}

describe('unlighthouse HTML PR comment', () => {
  it('keeps the scan attempt when only the publisher is retried', async () => {
    const input = JSON.stringify({
      ...JSON.parse(report([missing])),
      scanAttempt: '2',
    })
    const [first] = await post(input)
    expect(first!.body).toContain('/runs/234/attempts/2)')
    const previous = { id: 17, user: bot, body: first!.body }
    expect(await post(input, [previous])).toEqual([])
    const [legacy] = await post(report([missing]))
    expect(legacy!.body).toContain('/runs/234)')
    await expect(post(input.replace('"2"', '"2/other"'))).rejects.toThrow()
  })

  it('keeps the original evidence when the same run is retried', async () => {
    const first = github()
    await updateComment(context, JSON.stringify({
      ...JSON.parse(report([missing])),
      scanAttempt: '2',
    }), first.request)
    const original = first.writes[0]!.body
    expect(original).toContain('[View run](https://github.com/example/docs/actions/runs/234/attempts/2)')
    const retry = github([
      { id: 9, user: bot, body: original },
    ])
    await updateComment(context, JSON.stringify({
      ...JSON.parse(report()),
      scanAttempt: '3',
    }), retry.request)
    expect(retry.writes[0]!.body).toContain('[View run](https://github.com/example/docs/actions/runs/234/attempts/3)')
    expect(retry.writes[0]!.body).toContain('[First regression](https://github.com/example/docs/actions/runs/234/attempts/2)')
  })

  it('keeps clean PRs, existing issues and incomplete comparisons quiet', async () => {
    expect(await post(report())).toEqual([])
    expect(await post(report([missing], [missing]))).toEqual([])
    expect(await post(report([
      { ...good, title: null },
    ]))).toEqual([])
  })

  it('creates one actionable comment and edits it in place on recovery', async () => {
    const [first] = await post(report([missing]))
    expect(first).toMatchObject({ method: 'POST', path: '/issues/42/comments' })
    expect(first!.body).toContain('alt="Unlighthouse · Regression"')
    expect(first!.body).toContain('tag-new-dark.png')
    expect(first!.body).toContain('tag-new-light.png')
    expect(first!.body).toContain('**Meta description** on `/pricing`')
    expect(first!.body).toContain('`Present` → `Missing`')
    expect(first!.body).toContain('name="description"')
    expect(first!.body).toContain('https://github.com/example/docs/actions/runs/234')
    const comment = { id: 23, user: bot, body: first!.body }
    const other = {
      ...comment,
      id: 17,
      user: { login: 'someone', type: 'User' },
    }
    expect(await post(report([missing]), [comment])).toEqual([])
    const { writes, request } = github([
      ...Array.from({ length: 100 }).fill(other),
      comment,
    ])
    await updateComment({ ...context, run: '235' }, report(), request)
    expect(writes[0]!.body).toContain('[First regression](https://github.com/example/docs/actions/runs/234)')
    expect(writes).toMatchObject([
      { method: 'PATCH', path: '/issues/comments/23' },
    ])
    expect(writes[0]!.body).toContain('Fixed')
    expect(writes[0]!.body).toContain('`Missing` → `Present`')
    expect(writes[0]!.body).toContain('tag-fixed-light.png')
    expect(writes[0]!.body).toContain('/pricing')
    expect(writes[0]!.body).toContain('Meta description')
    expect(writes[0]!.body).not.toContain('1 new issue')
  })

  it('requires fresh evidence for the same page and check after a partial run', async () => {
    const [first] = await post(report([missing]))
    const previous = { id: 9, user: bot, body: first!.body }
    for (const input of [
      report([
        { ...good, description: null },
      ]),
      report([
        { ...good, path: '/other' },
      ]),
    ]) {
      const [partial] = await post(input, [previous])
      expect(partial!.body).toContain('Unverified')
      expect(partial!.body).toContain('tag-unverified-light.png')
      expect(partial!.body).not.toContain('Fixed')
      const [mixed] = await post(report([
        { ...good, title: false },
      ]), [
        { ...previous, body: partial!.body },
      ])
      expect(mixed!.body).toContain('Fixed')
      expect(mixed!.body).toContain('1 new issue')
    }
  })

  it('keeps missing baseline pages visible after a fix', async () => {
    const [first] = await post(report([missing]))
    const [update] = await post(report([good], [
      good,
      { ...good, path: '/omitted' },
    ]), [
      { id: 5, user: bot, body: first!.body },
    ])
    expect(update!.body).toContain('1 of 2 pages compared')
    expect(update!.body).toContain('Incomplete comparison')
  })

  it('links to preview setup without exposing the deployment or internal labels', async () => {
    const [item] = await post(JSON.stringify(compareHtml([missing], {
      pages: [good],
    }, 'preview').report))
    expect(item!.body).toContain('#compare-vercel-previews-automatically')
    expect(item!.body).not.toContain('Preview HTML')
    expect(item!.body).not.toContain('Prerendered')
  })

  it('ignores older heads and rejects arbitrary build text', async () => {
    const { request, writes } = github([], {
      ...current,
      head: {
        sha: 'b'.repeat(40),
      },
    })
    await updateComment(context, report([missing]), request)
    expect(writes).toEqual([])
    await expect(post(report([missing]).replace('/pricing', '/bad\u0060 @user'))).rejects.toThrow()
  })
})

it('uses labeled category stars for multiple issues and keeps the single finding compact', async () => {
  const [single] = await post(report([
    { ...good, viewport: false },
  ]))
  expect(single!.body).toContain('Mobile viewport')
  expect(single!.body).toContain('width=device-width')
  expect(single!.body).not.toContain('spark-')
  const [multi] = await post(report([
    {
      ...good,
      title: false,
      main: false,
      viewport: false,
      doctype: false,
    },
  ]))
  expect(multi!.body).toContain('4 new issues')
  expect(multi!.body).not.toContain('Meta description')
  for (const [slug, label] of [
    ['seo', 'SEO'],
    ['accessibility', 'Accessibility'],
    ['performance', 'Performance'],
    ['best-practices', 'Best practices'],
  ]) {
    expect(multi!.body).toContain(`spark-${slug}-light.png`)
    expect(multi!.body).toContain(`spark-${slug}-dark.png`)
    expect(multi!.body).toContain(`**${label}**`)
  }
  const [fixed] = await post(report(), [
    { id: 12, user: bot, body: multi!.body },
  ])
  expect(fixed!.method).toBe('PATCH')
  expect(fixed!.body).toContain('4 fixed')
  expect(fixed!.body).toContain('spark-seo-light.png')
  expect(fixed!.body).not.toContain('width=device-width')
})

it('never calls an absent button a verified fix', async () => {
  const [first] = await post(report([
    { ...good, button: false },
  ]))
  const [next] = await post(report([
    { ...good, button: 'notApplicable' },
  ]), [
    { id: 4, user: bot, body: first!.body },
  ])
  expect(next!.body).toContain('Unverified')
  expect(next!.body).not.toContain('Fixed')
})

it('bounds visible findings without losing recovery history', async () => {
  const base = Array.from({ length: 14 }, (_, i) => ({ ...good, path: `/docs/${i}` }))
  const [first] = await post(report(base.map(page => ({ ...page, title: false })), base))
  expect(first!.body).toContain('14 new issues')
  expect(first!.body).toContain('4 more findings')
  expect(first!.body).not.toContain('`/docs/13`')
  const [fixed] = await post(report(base, base), [
    { id: 11, user: bot, body: first!.body },
  ])
  expect(fixed!.body).toContain('14 fixed')
})
