import { updateComment } from './comment.ts'

const env = process.env
const repository = env.GITHUB_REPOSITORY!
const api = `${env.GITHUB_API_URL}/repos/${repository}`

async function request(path: string, method = 'GET', body?: string) {
  const response = await fetch(api + path, {
    method,
    headers: {
      'authorization': `Bearer ${env.GITHUB_TOKEN}`,
      'content-type': 'application/json',
      'accept': 'application/vnd.github+json',
    },
    body: body
      ? JSON.stringify({ body })
      : undefined,
    signal: AbortSignal.timeout(10000),
  })
  if (!response.ok)
    throw new Error(`GitHub returned HTTP ${response.status} for ${method} ${path}.`)
  return response.json()
}

updateComment({
  repository,
  number: Number(env.PR_NUMBER),
  sha: env.HEAD_SHA!,
  run: env.GITHUB_RUN_ID!,
}, env.REPORT!, request).catch((error) => {
  console.error(error)
  process.exitCode = 1
})
