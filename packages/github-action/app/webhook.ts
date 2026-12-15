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
  installation: number
  origin: string
  revision: string
  status: number
}

const pending = new Map<number, Promise<void>>()

export async function receive(req: Request, settings: Settings, handle: (delivery: Delivery) => Promise<void>) {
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
    work = handle({ ...preview, installation: installation.id, status: status.id }).finally(() => pending.delete(status.id))
    pending.set(status.id, work)
  }
  await work
  return new Response(null, { status: 202 })
}
