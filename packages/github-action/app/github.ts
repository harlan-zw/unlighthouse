import { createSign } from 'node:crypto'
import { githubRequest } from '../src/html-github.ts'

function encode(data: object) {
  return Buffer.from(JSON.stringify(data)).toString('base64url')
}

export async function installationRequest(installation: number, settings: { repository: string, repositoryId: number, appId: string, key: string }) {
  const now = Math.floor(Date.now() / 1000)
  const header = encode({ alg: 'RS256', typ: 'JWT' })
  const claims = encode({ iss: settings.appId, iat: now - 60, exp: now + 300 })
  const unsigned = `${header}.${claims}`
  const signature = createSign('RSA-SHA256').update(unsigned).sign(Buffer.from(settings.key, 'base64'), 'base64url')
  const response = await fetch(`https://api.github.com/app/installations/${installation}/access_tokens`, {
    method: 'POST',
    headers: {
      'authorization': `Bearer ${unsigned}.${signature}`,
      'accept': 'application/vnd.github+json',
      'content-type': 'application/json',
      'user-agent': 'Unlighthouse',
    },
    body: JSON.stringify({
      repository_ids: [settings.repositoryId],
      permissions: { pull_requests: 'write', deployments: 'read' },
    }),
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
  })
  if (!response.ok)
    throw new Error(`GitHub installation returned HTTP ${response.status}.`)
  const result = await response.json() as { token: string }
  return githubRequest(settings.repository, result.token)
}
