import type { IncomingMessage, ServerResponse } from 'node:http'
import { send } from '@vercel/queue'
import { required } from './settings.ts'
import { receive } from './webhook.ts'

export default async function webhook(req: IncomingMessage, res: ServerResponse) {
  if (req.method !== 'POST') {
    res.writeHead(405).end()
    return
  }
  try {
    const chunks: Buffer[] = []
    let size = 0
    for await (const chunk of req) {
      size += chunk.length
      if (size > 1024 * 1024) {
        res.writeHead(413).end()
        return
      }
      chunks.push(chunk)
    }
    const settings = {
      repository: required('PILOT_REPOSITORY'),
      repositoryId: Number(required('PILOT_REPOSITORY_ID')),
      project: required('PILOT_PROJECT'),
      team: required('PILOT_TEAM'),
      secret: required('APP_WEBHOOK_SECRET'),
    }
    const request = new Request('https://unlighthouse.dev/api/github', {
      method: 'POST',
      headers: {
        'x-hub-signature-256': String(req.headers['x-hub-signature-256'] ?? ''),
        'x-github-event': String(req.headers['x-github-event'] ?? ''),
      },
      body: Buffer.concat(chunks),
    })
    const result = await receive(request, settings, { send })
    res.writeHead(result.status).end()
  }
  catch (error) {
    console.error(error instanceof Error
      ? error.name
      : 'Preview delivery failed.')
    res.writeHead(500).end()
  }
}
