import { describe, expect, it, vi } from 'vitest'
import { artifactPublisher, renderArtifact } from '../src/artifact.ts'
import { updateComment } from '../src/comment.ts'
import { compareHtml } from '../src/html.ts'
import { passingPage } from './html-fixture'

const ctx = {
  number: 15,
  sha: 'a'.repeat(40),
  base: 'b'.repeat(40),
  run: '456',
  repository: 'example/site',
}
const repo = { full_name: ctx.repository }
const pull = {
  number: 15,
  state: 'open',
  head: { sha: ctx.sha, repo },
  base: { sha: ctx.base, repo },
}
const page = { ...passingPage, path: '/satori/default' }
const changed = {
  ...page,
  title: false,
  main: false,
  viewport: false,
}
const report = compareHtml([changed], {
  pages: [page],
}, 'preview').report
const input = JSON.stringify(report)
function github() {
  const bodies: string[] = []
  const request = vi.fn(async (path: string, method = 'GET', body = '') => {
    if (method !== 'GET')
      bodies.push(body)
    return path === '/pulls/15'
      ? pull
      : []
  })
  return { bodies, request }
}
describe('combined PR report', () => {
  it('renders one self-contained report from the same checks as the comment', async () => {
    const html = renderArtifact(ctx, report)
    expect(html).toContain('3 new issues')
    expect(html).toContain('example/site')
    expect(html).toContain('&lt;title&gt;')
    expect(html).not.toMatch(/<script|https?:\/\/|<iframe|<img /i)
    const { request, bodies } = github()
    const publish = vi.fn(async () => 7)
    await updateComment({ ...ctx, publish }, input, request)
    expect(publish).toHaveBeenCalledOnce()
    expect(bodies[0]).toContain('3 new issues')
    expect(bodies[0]).toContain('View report](https://github.com/example/site/pull/15/artifacts/7)')
  })
  it('keeps the fix even without artifact access and never sends arbitrary HTML', async () => {
    const { request, bodies } = github()
    const publish = vi.fn().mockRejectedValue(new Error('Unavailable'))
    await updateComment({ ...ctx, publish }, input, request)
    expect(bodies[0]).toContain('How to fix')
    expect(bodies[0]).not.toContain('View report')
    await expect(updateComment({ ...ctx, publish }, input.replace('/satori/default', '/<script>'), request)).rejects.toThrow()
    expect(publish).toHaveBeenCalledOnce()
  })
  it('does not post to stale or unrelated PRs', async () => {
    const { request, bodies } = github()
    const publish = vi.fn(async () => 1)
    await updateComment({
      ...ctx,
      sha: 'c'.repeat(40),
      publish,
    }, input, request)
    expect(publish).not.toHaveBeenCalled()
    expect(bodies).toEqual([])
  })
})

it('does not update the comment when a newer push lands during publication', async () => {
  const { request, bodies } = github()
  const publish = async () => {
    request.mockResolvedValueOnce({
      ...pull,
      head: {
        ...pull.head,
        sha: 'f'.repeat(40),
      },
    })
    return 1
  }
  await updateComment({ ...ctx, publish }, input, request)
  expect(bodies).toEqual([])
})

it('rejects mismatched or untrusted check evidence before writing', async () => {
  const { request } = github()
  const publish = vi.fn(async () => 1)
  for (const evidence of [
    [true, true],
    [true, '<script>'],
  ]) {
    const data = JSON.parse(input)
    data.pages[0].evidence.title = evidence
    await expect(updateComment({ ...ctx, publish }, JSON.stringify(data), request)).rejects.toThrow()
  }
  expect(publish).not.toHaveBeenCalled()
  expect(request).not.toHaveBeenCalled()
})

it('keeps the current and previous outcomes distinct in the fix report', () => {
  const recovery = compareHtml([
    { ...page, link: 'notApplicable', button: null },
  ], {
    pages: [changed],
  }, 'preview').report
  const html = renderArtifact(ctx, recovery)
  expect(html).toContain('Incomplete comparison')
  expect(html).toContain('Not applicable')
  expect(html).toContain('Unavailable')
  expect(html).toContain('Fixed<b>3')
})

it('updates one artifact per project and only links a confirmed commit', async () => {
  const env = { ...ctx, project: 'shop' }
  const publish = artifactPublisher(ctx.repository, 'test')
  const response = { type: 'embedded_html', number: 8, commit_oid: ctx.sha }
  const send = vi.fn()
    .mockResolvedValueOnce(Response.json(response))
    .mockResolvedValueOnce(Response.json({ ...response, commit_oid: ctx.base }))
  vi.stubGlobal('fetch', send)
  try {
    expect(await publish(env, report)).toBe(8)
    const [url, options] = send.mock.calls[0]!
    expect(url).toBe('https://api.github.com/repos/example/site/pulls/15/artifacts/Unlighthouse-shop')
    expect(options.method).toBe('PUT')
    expect(JSON.parse(options.body)).toMatchObject({
      type: 'embedded_html',
      body: expect.stringContaining('3 new issues'),
      commit_oid: ctx.sha,
    })
    await expect(publish(env, report)).rejects.toThrow('revision')
  }
  finally {
    vi.unstubAllGlobals()
  }
})

it('reports the same tracked fixes after reverting a PR to a passing base', async () => {
  const { request, bodies } = github()
  await updateComment(ctx, input, request)
  const previous = {
    id: 7,
    user: { login: 'github-actions[bot]', type: 'Bot' },
    body: bodies[0],
  }
  const restored = compareHtml([page], {
    pages: [page],
  }, 'preview').report
  let html = ''
  await updateComment({
    ...ctx,
    run: '457',
    publish: async (...args) => {
      html = renderArtifact(...args)
      return 1
    },
  }, JSON.stringify(restored), async (path, method = 'GET', body = '') => {
    if (method === 'PATCH')
      bodies.push(body)
    return path === '/pulls/15'
      ? pull
      : [previous]
  })
  expect(bodies[1]).toContain('3 fixed')
  expect(html).toContain('3 fixed')
  expect(html.match(/class="row \w+ fixed"/g)).toHaveLength(3)
  expect(html).toContain('Failed earlier in this PR.')
})

it('labels the actual snapshot even when it predates the PR base', () => {
  const revision = 'e'.repeat(40)
  const html = renderArtifact(ctx, compareHtml([page], {
    pages: [page],
    revision,
  }).report)
  expect(html).toContain(revision)
  expect(html).not.toContain(ctx.base)
})
