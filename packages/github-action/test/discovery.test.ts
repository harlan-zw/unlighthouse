import { describe, expect, it } from 'vitest'
import { deploymentPreview, wranglerPreview } from '../src/html-discovery.ts'

const sha = 'a'.repeat(40)
const url = 'https://8b020a11.docs.pages.dev'
const status = { state: 'success', environment_url: url }
const deployment = { environment: 'Preview', production_environment: false, sha }
const event = { deployment, deployment_status: status }

describe('preview discovery', () => {
  const environment = 'Preview – docs'
  const creator = { login: 'vercel[bot]' }
  const origin = 'https://docs-j5395dd3u-my-team-47a10b37.vercel.app'
  const project = { ...deployment, environment, creator }
  it('requires Vercel for automatic baselines even on unnamed projects', () => {
    const payload = {
      deployment: { ...deployment, creator },
      deployment_status: { ...status, creator, environment_url: origin },
    }
    expect(deploymentPreview('deployment_status', payload, sha, true)).toEqual({ origin, revision: sha })
    expect(deploymentPreview('deployment_status', { ...payload, deployment }, sha, true)).toBeUndefined()
    expect(deploymentPreview('deployment_status', {
      ...payload,
      deployment_status: { ...status, environment_url: origin },
    }, sha, true)).toBeUndefined()
  })
  const success = {
    ...status,
    environment,
    creator,
    environment_url: origin,
  }
  it('matches a Vercel project when two previews share a commit', () => {
    const payload = { deployment: project, deployment_status: success }
    expect(deploymentPreview('deployment_status', payload, sha)).toEqual({ origin, revision: sha })
  })
  it.each([
    { environment_url: 'https://docs-edge-j5395dd3u-my-team-47a10b37.vercel.app' },
    { environment_url: url },
    { environment: 'Preview – docs-edge' },
    { environment: 'Production' },
    {
      creator: { login: 'other' },
    },
  ])('skips a status that does not match the Vercel project', (change) => {
    expect(deploymentPreview('deployment_status', {
      deployment: project,
      deployment_status: {
        ...success,
        ...change,
      },
    }, sha)).toBeUndefined()
  })
  it('uses the preview origin from a successful deployment for the workflow commit', () => {
    expect(deploymentPreview('deployment_status', event, sha)).toEqual({ origin: url, revision: sha })
  })
  it.each([
    {
      ...event,
      deployment: {
        ...deployment,
        sha: 'b'.repeat(40),
      },
    },
    {
      ...event,
      deployment: { ...deployment, production_environment: true },
    },
    {
      ...event,
      deployment: { ...deployment, environment: 'Production' },
    },
    {
      ...event,
      deployment_status: { ...status, state: 'failure' },
    },
    {
      ...event,
      deployment_status: { ...status, environment: 'Production' },
    },
    {
      ...event,
      deployment_status: { state: 'success', target_url: url },
    },
  ])('skips failed, mismatched or ambiguous events', (payload) => {
    expect(deploymentPreview('deployment_status', payload, sha)).toBeUndefined()
  })
  it.each([
    'https://docs.pages.dev',
    'https://docs.pages.dev.other.com',
    'https://docs.pages.dev:444',
    'https://token@8b020a11.docs.pages.dev',
    'https://8b020a11.docs.pages.dev/?secret=x',
    'http://localhost:3000',
    'https://127.0.0.1',
    'https://dashboard.example.com',
  ])('never infers an origin from %s', (environment_url) => {
    expect(deploymentPreview('deployment_status', {
      deployment,
      deployment_status: { ...status, environment_url },
    }, sha)).toBeUndefined()
  })
  it('records the commit Vercel deployed instead of the default branch SHA', () => {
    const origin = 'https://docs-abcd12345-team.vercel.app'
    const payload = {
      environment: 'preview',
      git: { sha },
      url: origin,
    }
    const input = { action: 'vercel.deployment.success', client_payload: payload }
    const detect = (event: unknown) => deploymentPreview('repository_dispatch', event, 'b'.repeat(40))
    expect(detect(input)).toEqual({ origin, revision: sha })
    expect(detect({ ...input, action: 'vercel.deployment.failed' })).toBeUndefined()
    expect(detect({
      ...input,
      client_payload: { ...payload, environment: 'production' },
    })).toBeUndefined()
    expect(detect({
      ...input,
      client_payload: { ...payload, url },
    })).toBeUndefined()
    expect(detect({
      ...input,
      client_payload: { ...payload, git: {} },
    })).toBeUndefined()
  })

  const record = {
    type: 'preview',
    version: 1,
    worker_name: 'docs',
    deployment_id: 'a3ed50ba-22b5-404b-ad34-092766ac30ea',
    preview_urls: ['https://branch-docs.test.workers.dev'],
    deployment_urls: ['https://a3ed50ba-docs.test.workers.dev/'],
  }
  it('reads the unique Wrangler deployment and ignores the branch URL', () => {
    const input = [
      '{"type":"other"}',
      JSON.stringify(record),
      '',
    ].join('\n')
    expect(wranglerPreview(input)).toBe('https://a3ed50ba-docs.test.workers.dev')
  })
  it('rejects missing, mismatched or multiple deployment records', () => {
    for (const input of [
      'malformed',
      JSON.stringify({ ...record, deployment_urls: [] }),
      JSON.stringify({ ...record, deployment_urls: record.preview_urls }),
      JSON.stringify({ ...record, worker_name: 'other' }),
      [
        JSON.stringify(record),
        JSON.stringify(record),
      ].join('\n'),
    ])
      expect(wranglerPreview(input)).toBeUndefined()
  })
})
