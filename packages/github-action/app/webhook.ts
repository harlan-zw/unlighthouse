import type { QueueClient } from '@vercel/queue'
import { createHmac, timingSafeEqual } from 'node:crypto'
import { vercelProject } from '../src/html-comparison.ts'
import { deploymentPreview } from '../src/html-discovery.ts'

interface Settings {
  repository: string
  repositoryId: number
  project: string
  team: string
  secret: string
}

export interface Delivery {
  repositoryId: number
  installation: number
  origin: string
  revision: string
  status: number
}

const pending = new Map<number, Promise<unknown>>()

export async function receive(req: Request, settings: Settings, queue: Pick<QueueClient, 'send'>) {
  if (req.method !== 'POST')
    return new Response(null, { status: 405 })
  const signature = req.headers.get('x-hub-signature-256') ?? ''
  if (!settings.secret || !/^sha256=[a-f0-9]{64}$/.test(signature))
    return new Response(null, { status: 401 })
  const body = await req.text()
  const digest = createHmac('sha256', settings.secret).update(body).digest()
  if (!timingSafeEqual(Buffer.from(signature.slice(7), 'hex'), digest))
    return new Response(null, { status: 401 })
  const ignored = new Response(null, { status: 204 })
  if (req.headers.get('x-github-event') !== 'deployment_status')
    return ignored
  const event = JSON.parse(body)
  const { repository, installation, deployment, deployment_status: status } = event
  if (repository?.id !== settings.repositoryId || repository.full_name !== settings.repository || repository.private !== false
    || !Number.isSafeInteger(installation?.id) || installation.id < 1 || !Number.isSafeInteger(status?.id)
    || deployment?.creator?.login !== 'vercel[bot]' || status.creator?.login !== 'vercel[bot]') {
    return ignored
  }
  const preview = deploymentPreview('deployment_status', event, deployment.sha)
  const site = preview && vercelProject(preview.origin)
  if (!preview || !site || site.project !== settings.project || site.team !== settings.team)
    return ignored
  let work = pending.get(status.id)
  if (!work) {
    const delivery: Delivery = {
      ...preview,
      repositoryId: repository.id,
      installation: installation.id,
      status: status.id,
    }
    const publish = queue.send('unlighthouse-preview', delivery, {
      idempotencyKey: `${repository.id}-${status.id}`,
      retentionSeconds: 3600,
    })
    // Leave time for GitHub to receive an error if the queue is unavailable.
    const deadline = Promise.withResolvers<never>()
    const timer = setTimeout(() => deadline.reject(new Error('Queue publish timed out.')), 5000)
    work = Promise.race([publish, deadline.promise]).finally(() => {
      clearTimeout(timer)
      pending.delete(status.id)
    })
    pending.set(status.id, work)
  }
  await work
  return new Response(null, { status: 202 })
}
