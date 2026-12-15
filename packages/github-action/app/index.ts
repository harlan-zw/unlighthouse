import type { IncomingMessage, ServerResponse } from 'node:http'
import { installationRequest } from './github.ts'
import { scanDelivery } from './scan.ts'
import { receive } from './webhook.ts'

function required(name: string) {
  const value = process.env[name]
  if (!value)
    throw new Error(`Missing ${name}`)
  return value
}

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
      bot: required('PILOT_BOT'),
      secret: required('APP_WEBHOOK_SECRET'),
      appId: required('APP_ID'),
      key: required('APP_KEY_BASE64'),
    }
    const request = new Request('https://unlighthouse.dev/api/github', {
      method: 'POST',
      headers: {
        'x-hub-signature-256': String(req.headers['x-hub-signature-256'] ?? ''),
        'x-github-event': String(req.headers['x-github-event'] ?? ''),
      },
      body: Buffer.concat(chunks),
    })
    const result = await receive(request, settings, async (event) => {
      const request = await installationRequest(event.installation, settings)
      const status = await scanDelivery(event, settings, request)
      process.stdout.write(`Preview ${event.status} · ${status}\n`)
    })
    res.writeHead(result.status).end()
  }
  catch (error) {
    console.error(error instanceof Error && error.message.startsWith('GitHub ')
      ? error.message
      : 'Preview delivery failed.')
    res.writeHead(500).end()
  }
}
