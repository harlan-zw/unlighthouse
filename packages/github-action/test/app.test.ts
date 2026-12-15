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
  it('allows another publish when a previous queue request never completes', async () => {
    vi.useFakeTimers()
    try {
      const send = vi.fn().mockReturnValueOnce(new Promise(() => {})).mockResolvedValue({})
      const failed = expect(receive(request(data), settings, { send })).rejects.toThrow('timed out')
      await vi.advanceTimersByTimeAsync(5100)
      await failed
      const retried = receive(request(data), settings, { send })
      await vi.advanceTimersByTimeAsync(1)
      expect(send).toHaveBeenCalledTimes(2)
      expect((await retried).status).toBe(202)
    }
    finally {
      vi.useRealTimers()
    }
  })

  it('acknowledges a saved delivery without waiting for the scan', async () => {
    const saved = Promise.withResolvers<void>()
    const send = vi.fn().mockReturnValue(saved.promise)
    const acknowledged = vi.fn()
    const result = receive(request(data), settings, { send }).then(acknowledged)
    await new Promise<void>(resolve => setImmediate(resolve))
    expect(acknowledged).not.toHaveBeenCalled()
    expect(send).toHaveBeenCalledWith('unlighthouse-preview', {
      repositoryId: 4,
      installation: 9,
      origin: data.deployment_status.environment_url,
      revision: data.deployment.sha,
      status: 3,
    }, expect.objectContaining({ idempotencyKey: '4-3' }))
    saved.resolve()
    await result
    expect(acknowledged).toHaveBeenCalledWith(expect.objectContaining({ status: 202 }))
  })

  it('leaves failed queue writes available for redelivery', async () => {
    const send = vi.fn().mockRejectedValueOnce(new Error('queue unavailable')).mockResolvedValue({})
    await expect(receive(request(data), settings, { send })).rejects.toThrow('queue unavailable')
    expect((await receive(request(data), settings, { send })).status).toBe(202)
    expect(send).toHaveBeenCalledTimes(2)
  })

  it('accepts the signed preview only for the selected repository and project', async () => {
    const send = vi.fn().mockResolvedValue({})
    expect((await receive(request(data, 'bad'), settings, { send })).status).toBe(401)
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
    ]) expect((await receive(request(event), settings, { send })).status).toBe(204)
    expect(send).not.toHaveBeenCalled()
    expect((await receive(request(data), settings, { send })).status).toBe(202)
    expect(send).toHaveBeenCalledOnce()
  })
})

it('coalesces simultaneous retries of the same delivery', async () => {
  const send = vi.fn().mockImplementation(() => new Promise<void>(resolve => setImmediate(resolve)))
  await Promise.all([
    receive(request(data), settings, { send }),
    receive(request(data), settings, { send }),
  ])
  expect(send).toHaveBeenCalledOnce()
})
