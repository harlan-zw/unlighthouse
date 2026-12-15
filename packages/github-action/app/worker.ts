import type { Delivery } from './webhook.ts'
import { QueueClient } from '@vercel/queue'
import { vercelProject } from '../src/html-comparison.ts'
import { installationRequest } from './github.ts'
import { scanDelivery } from './scan.ts'
import { required } from './settings.ts'

const queue = new QueueClient()

export default queue.handleNodeCallback<Delivery>(async (event) => {
  const settings = {
    repository: required('PILOT_REPOSITORY'),
    repositoryId: Number(required('PILOT_REPOSITORY_ID')),
    project: required('PILOT_PROJECT'),
    team: required('PILOT_TEAM'),
    bot: required('PILOT_BOT'),
    appId: required('APP_ID'),
    key: required('APP_KEY_BASE64'),
  }
  const site = vercelProject(event.origin)
  if (event.repositoryId !== settings.repositoryId || site?.project !== settings.project || site.team !== settings.team)
    return
  const request = await installationRequest(event.installation, settings)
  const status = await scanDelivery(event, settings, request)
  process.stdout.write(`Preview ${event.status} · ${status}\n`)
}, { visibilityTimeoutSeconds: 90 })
