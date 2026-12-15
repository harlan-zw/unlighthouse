import { describe, expect, it } from 'vitest'
import { updatePreviewComment } from '../src/comment.ts'
import { confirmDispatch, resolveComparison } from '../src/html-comparison.ts'

import { findPull } from '../src/html-github.ts'
import { compareHtml } from '../src/html.ts'
import { passingPage } from './html-fixture'

const repository = 'acme/docs'
const repo = { full_name: repository }
const revision = 'a'.repeat(40)
const base = 'b'.repeat(40)
const pull = {
  number: 12,
  state: 'open',
  head: { sha: revision, repo },
  base: { sha: base, repo },
}
const creator = { login: 'vercel[bot]' }
const deployment = {
  id: 44,
  sha: base,
  creator,
  environment: 'Production – docs',
  production_environment: false,
}
const status = {
  state: 'success',
  environment: deployment.environment,
  creator,
  environment_url: 'https://docs-ab1234def-team.vercel.app',
}
const preview = { origin: 'https://docs-987654321-team.vercel.app', revision }

describe('automatic comparison', () => {
  it('publishes only from the default branch for the latest successful Vercel preview', async () => {
    const event = {
      action: 'vercel.deployment.success',
      repository: { default_branch: 'main' },
      client_payload: {
        git: { sha: revision },
        environment: 'preview',
        url: preview.origin,
      },
    }
    const record = { ...deployment, sha: revision, environment: 'Preview – docs' }
    const success = { ...status, environment: record.environment, environment_url: preview.origin }
    function confirm(ref = 'refs/heads/main', records = [record], statuses = [success], payload = event) {
      return confirmDispatch(payload, ref, async (path) => {
        if (path === `/deployments?sha=${revision}&per_page=100`)
          return records
        if (path === '/deployments/44/statuses?per_page=1')
          return statuses
        throw new Error(path)
      })
    }
    expect(await confirm()).toEqual({ project: 'docs', sha: revision })
    expect(await confirm('refs/heads/preview')).toBeUndefined()
    expect(await confirm(undefined, [])).toBeUndefined()
    expect(await confirm(undefined, [
      { ...record, sha: base },
    ])).toBeUndefined()
    expect(await confirm(undefined, [
      {
        ...record,
        creator: { login: 'other' },
      },
    ])).toBeUndefined()
    expect(await confirm(undefined, undefined, [
      { ...success, environment_url: status.environment_url },
      success,
    ])).toBeUndefined()
    expect(await confirm(undefined, undefined, [
      { ...success, state: 'failure' },
    ])).toBeUndefined()
    expect(await confirm(undefined, undefined, [
      {
        ...success,
        creator: { login: 'other' },
      },
    ])).toBeUndefined()
    expect(await confirm(undefined, undefined, undefined, {
      ...event,
      client_payload: { ...event.client_payload, environment: 'production' },
    })).toBeUndefined()
  })

  it('requires one current open PR from this repository', async () => {
    for (const prs of [
      [],
      [pull, pull],
      [
        { ...pull, state: 'closed' },
      ],
      [
        {
          ...pull,
          head: { sha: base, repo },
        },
      ],
      [
        {
          ...pull,
          head: {
            sha: revision,
            repo: { full_name: 'fork/docs' },
          },
        },
      ],
    ]) {
      expect(await findPull(repository, revision, async () => prs)).toBeUndefined()
    }
  })

  function compare(records: unknown[], statuses: unknown[]) {
    return resolveComparison(repository, preview, async (path) => {
      if (path === `/commits/${revision}/pulls?per_page=100`)
        return [pull]
      if (path === `/deployments?sha=${base}&per_page=100`)
        return records
      if (path === '/deployments/44/statuses?per_page=1')
        return statuses
      throw new Error(path)
    })
  }
  it('matches the base deployment even when Vercel sets production_environment to false', async () => {
    expect(await compare([
      { ...deployment, id: 45, environment: 'Production – docs-edge' },
      deployment,
    ], [status])).toEqual({
      origin: status.environment_url,
      number: 12,
      base,
      revision,
    })
  })
  it('skips a failed or mismatched deployment without using another branch', async () => {
    for (const change of [
      { sha: revision },
      {
        creator: { login: 'other' },
      },
      { environment: 'Preview – docs' },
    ]) {
      expect(await compare([
        {
          ...deployment,
          ...change,
        },
      ], [status])).toBeUndefined()
    }
    for (const change of [
      { state: 'failed' },
      { environment: 'Production – another' },
      {
        creator: { login: 'other' },
      },
      { environment_url: preview.origin },
      { environment_url: 'https://docs-ab1234def-other.vercel.app' },
      { environment_url: 'https://docs-edge-ab1234def-team.vercel.app' },
      { environment_url: 'https://docs.vercel.app' },
    ]) {
      expect(await compare([deployment], [
        {
          ...status,
          ...change,
        },
      ])).toBeUndefined()
    }
  })
})

describe('deployment comments', () => {
  const page = { ...passingPage, description: false }
  const context = {
    repository,
    sha: revision,
    run: '101',
    project: 'docs',
  }
  const comparison = { number: pull.number, base, revision }
  const report = (title: boolean) => JSON.stringify({
    ...compareHtml([
      { ...page, title },
    ], {
      pages: [page],
    }, 'preview').report,
    scanAttempt: '2',
    comparison,
  })

  it('creates one comment, updates on recovery and ignores stale or ambiguous heads', async () => {
    const comments: { id: number, user: { login: string, type: string }, body: string }[] = []
    const writes: string[] = []
    let current = pull
    let matches = [pull]
    const request = async (path: string, method = 'GET', body = '') => {
      if (path.startsWith('/commits/'))
        return matches
      if (path === '/pulls/12')
        return current
      if (method === 'GET')
        return comments
      writes.push(`${method} ${path}`)
      comments[0] = {
        id: 9,
        body,
        user: { login: 'github-actions[bot]', type: 'Bot' },
      }
    }
    await updatePreviewComment(context, report(true), request)
    await updatePreviewComment(context, report(false), request)
    expect(comments[0]?.body).toContain('Page title')
    expect(comments[0]?.body).not.toContain('Meta description')
    current = {
      ...pull,
      base: {
        ...pull.base,
        sha: 'c'.repeat(40),
      },
    }
    await updatePreviewComment(context, report(true), request)
    current = pull
    matches = [pull, pull]
    await updatePreviewComment(context, report(true), request)
    expect(writes).toEqual(['POST /issues/12/comments'])
    matches = [pull]
    await updatePreviewComment({ ...context, run: '102' }, report(true), request)
    expect(comments[0]?.body).toContain('Fixed')
    expect(comments[0]?.body).toContain('/actions/runs/101/attempts/2)')
    expect(comments[0]?.body).toContain('/actions/runs/102/attempts/2)')
    await updatePreviewComment({ ...context, sha: base }, report(false), request)
    expect(writes).toEqual(['POST /issues/12/comments', 'PATCH /issues/comments/9'])
  })
})
