import { createHmac } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { receive } from '../app/webhook.ts'

const secret = 'test-webhook'
const settings = {
  repository: 'example/docs',
  repositoryId: 4,
  project: 'docs',
  team: 'team',
  secret,
}
const creator = { login: 'vercel[bot]' }
const environment = 'Preview – docs'
const data = {
  repository: { id: 4, full_name: 'example/docs', private: false },
  installation: { id: 9 },
  deployment: {
    id: 44,
    sha: 'a'.repeat(40),
    creator,
    environment,
    production_environment: false,
  },
  deployment_status: {
    id: 3,
    creator,
    environment,
    state: 'success',
    environment_url: 'https://docs-bbbbbbbbb-team.vercel.app',
  },
}
function request(event: unknown, key = secret) {
  const body = JSON.stringify(event)
  return new Request('https://app.example/api/github', {
    method: 'POST',
    body,
    headers: {
      'x-hub-signature-256': `sha256=${createHmac('sha256', key).update(body).digest('hex')}`,
      'x-github-event': 'deployment_status',
    },
  })
}
describe('private installation', () => {
  it('accepts the signed preview only for the selected repository and project', async () => {
    const scan = vi.fn(async () => {})
    expect((await receive(request(data, 'bad'), settings, scan)).status).toBe(401)
    for (const event of [
      {
        ...data,
        repository: { ...data.repository, private: true },
      },
      {
        ...data,
        repository: { ...data.repository, id: 5 },
      },
      {
        ...data,
        repository: { ...data.repository, full_name: 'other/docs' },
      },
      {
        ...data,
        deployment: { ...data.deployment, environment: 'Production – docs' },
      },
      {
        ...data,
        deployment_status: { ...data.deployment_status, environment_url: 'https://docs-bbbbbbbbb-other.vercel.app' },
      },
      {
        ...data,
        deployment_status: { ...data.deployment_status, state: 'failure' },
      },
      { ...data, installation: null },
    ]) expect((await receive(request(event), settings, scan)).status).toBe(204)
    expect(scan).not.toHaveBeenCalled()
    expect((await receive(request(data), settings, scan)).status).toBe(202)
    expect(scan).toHaveBeenCalledOnce()
  })
})

it('coalesces simultaneous retries of the same delivery', async () => {
  const scan = vi.fn(async () => new Promise<void>(resolve => setImmediate(resolve)))
  await Promise.all([
    receive(request(data), settings, scan),
    receive(request(data), settings, scan),
  ])
  expect(scan).toHaveBeenCalledOnce()
})
