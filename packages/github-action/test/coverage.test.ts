import { describe, expect, it, vi } from 'vitest'
import { updateComment, updatePreviewComment } from '../src/comment.ts'
import { checkPublisher } from '../src/coverage.ts'
import { compareHtml } from '../src/html.ts'
import { passingPage as page } from './html-fixture'

const repository = 'example/site'
const repo = { full_name: repository }
const sha = 'a'.repeat(40)
const base = 'b'.repeat(40)
const pull = {
  number: 7,
  state: 'open',
  head: { repo, sha },
  base: { repo, sha: base },
}
const ctx = {
  repository,
  project: 'docs',
  run: '53',
  sha,
}
const comparison = { number: 7, base, revision: sha }
async function request(path: string) {
  if (path.startsWith('/commits/'))
    return [pull]
  if (path === '/pulls/7')
    return pull
  if (path.startsWith('/issues/7/comments'))
    return []
  throw new Error(path)
}
function input(current: Parameters<typeof compareHtml>[0][number], available = true) {
  return JSON.stringify({
    ...compareHtml([current], available
      ? {
          pages: [page],
        }
      : null, 'preview').report,
    comparison: available ? comparison : undefined,
    scanAttempt: '2',
  })
}

function harness() {
  const runs: any[] = []
  const api = vi.fn(async (path: string, method?: string, data?: object) => {
    if (path.includes('check-runs?'))
      return { check_runs: runs }
    if (method === 'POST') {
      runs.push({
        ...data,
        id: 19,
        app: { slug: 'github-actions' },
      })
    }
    else if (path === '/check-runs/19' && method === 'PATCH') {
      Object.assign(runs[0], data)
    }
    else {
      throw new Error(path)
    }
    return runs[0]
  })
  return {
    check: checkPublisher(api),
    api,
    runs,
  }
}

describe('pR coverage', () => {
  it('publishes on the PR head when comments stay quiet and updates a duplicate delivery', async () => {
    const { check, api, runs } = harness()
    await updatePreviewComment({ ...ctx, check }, input(page), request)
    expect(runs[0]).toMatchObject({
      head_sha: sha,
      conclusion: 'success',
      status: 'completed',
      output: {
        title: expect.stringContaining('1 of 1'),
      },
    })
    expect(runs[0].output.summary).toContain('`/`')
    expect(runs[0].output.summary).toContain('53/attempts/2')
    await updatePreviewComment({ ...ctx, check }, input(page), request)
    expect(runs).toHaveLength(1)
    expect(api.mock.calls.filter(([,method]) => method === 'POST')).toHaveLength(1)
  })
  it('keeps missing baselines and incomplete pages neutral', async () => {
    const { check, runs } = harness()
    await updatePreviewComment({ ...ctx, check }, input(page, false), request)
    expect(runs[0]).toMatchObject({
      conclusion: 'neutral',
      output: { title: 'Comparison unavailable' },
    })
    await updatePreviewComment({ ...ctx, check }, input({ ...page, title: null }), request)
    expect(runs[0]).toMatchObject({
      conclusion: 'neutral',
      output: {
        title: expect.stringContaining('0 of 1'),
      },
    })
    expect(runs[0].output.summary).toContain('Incomplete')
  })
  it('surfaces new issues without blocking a merge', async () => {
    const { check, runs } = harness()
    await updatePreviewComment({ ...ctx, check }, input({ ...page, title: false }), request)
    expect(runs[0]).toMatchObject({
      conclusion: 'neutral',
      output: {
        title: expect.stringContaining('1 new issue'),
      },
    })
    expect(runs[0].output.summary).toContain('Page title missing')
  })
  it('does not publish on an old base or a different PR', async () => {
    const { check, api } = harness()
    await updatePreviewComment({ ...ctx, check }, input(page).replace(base, sha), request)
    await updatePreviewComment({ ...ctx, check }, input(page), async () => [])
    expect(api).not.toHaveBeenCalled()
  })
  it('uses the measured revision for a saved snapshot', async () => {
    const { check, runs } = harness()
    const revision = 'e'.repeat(40)
    const report = compareHtml([page], {
      pages: [page],
      revision,
    }).report
    await updateComment({
      repository,
      run: '82',
      base,
      number: 7,
      sha,
      check,
    }, JSON.stringify(report), request)
    expect(runs[0].output.summary).toContain('eeeeeee')
    expect(runs[0].output.summary).not.toContain('bbbbbbb')
  })
})

it('keeps PR findings when GitHub cannot publish a check', async () => {
  const check = vi.fn().mockRejectedValue(new Error('check unavailable'))
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const writes: string[] = []
  try {
    await updatePreviewComment({ ...ctx, check }, input({ ...page, title: false }), async (path, method, body) => {
      if (method === 'POST')
        writes.push(body!)
      return request(path)
    })
    expect(writes[0]).toContain('Missing')
    expect(warn).toHaveBeenCalled()
  }
  finally {
    warn.mockRestore()
  }
})

it('never reports complete coverage when evidence is incomplete', async () => {
  const { check, runs } = harness()
  const data = JSON.parse(input({ ...page, title: null }))
  data.complete = 1
  await expect(updatePreviewComment({ ...ctx, check }, JSON.stringify(data), request)).rejects.toThrow('coverage')
  expect(runs).toEqual([])
})

it('directs local previews to the saved snapshot when no baseline is available', async () => {
  const { check, runs } = harness()
  await updateComment({
    repository,
    run: '82',
    base,
    number: 7,
    sha,
    check,
  }, input(page, false), request)
  expect(runs[0].output.summary).toContain('snapshot')
})
