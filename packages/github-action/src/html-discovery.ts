import { z } from 'zod'

const commit = z.string().regex(/^[a-f0-9]{40}$/)
const preview = z.string().regex(/^preview$/i)
const vercelBot = z.object({
  login: z.literal('vercel[bot]'),
})
const projectPreview = z.string().regex(/^Preview – [a-z0-9-]+$/)
const github = z.object({
  deployment: z.object({
    sha: commit,
    environment: preview,
    production_environment: z.literal(false),
  }),
  deployment_status: z.object({
    state: z.literal('success'),
    environment: preview.optional(),
    environment_url: z.string(),
  }),
})
const githubProject = z.object({
  deployment: github.shape.deployment.extend({ environment: projectPreview, creator: vercelBot }),
  deployment_status: github.shape.deployment_status.extend({ environment: projectPreview, creator: vercelBot }),
})
const githubEvent = z.union([github, githubProject])
const vercel = z.object({
  action: z.literal('vercel.deployment.success'),
  client_payload: z.object({
    git: z.object({ sha: commit }),
    environment: preview,
    url: z.string(),
  }),
})

// Discovered URLs are external data. Keep explicit URLs as the opt-in for
// custom domains and local servers. Never substitute a dashboard or log URL.
function hostedOrigin(value: string, vercelOnly = false) {
  if (!/^https:\/\/[a-z0-9.-]+\/?$/i.test(value))
    return
  const url = URL.parse(value)
  if (!url)
    return
  const host = url.hostname
  if (/^[a-z0-9-]+-[a-z0-9]{9}-[a-z0-9-]+\.vercel\.app$/.test(host))
    return url.origin
  if (!vercelOnly && (/^[a-f0-9]{8}\.[a-z0-9-]+\.pages\.dev$/.test(host)
    || /^[a-f0-9]{8}-[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/.test(host))) {
    return url.origin
  }
}

export function deploymentPreview(event: string, payload: unknown, workflowSha: string, vercelOnly = false) {
  if (event === 'deployment_status') {
    if (vercelOnly && !z.object({
      deployment: z.object({ creator: vercelBot }),
      deployment_status: z.object({ creator: vercelBot }),
    }).safeParse(payload).success) {
      return
    }
    const result = githubEvent.safeParse(payload)
    if (!result.success || result.data.deployment.sha !== workflowSha)
      return
    const { deployment, deployment_status: status } = result.data
    const origin = hostedOrigin(status.environment_url, vercelOnly)
    if (!origin)
      return
    // Vercel names each project when a repository has multiple previews.
    // Match the whole project before the deployment ID, including hyphens.
    const [, project] = deployment.environment.split(' – ')
    if (project) {
      const prefix = `https://${project}-`
      if (status.environment !== deployment.environment || !origin.startsWith(prefix)
        || !/^[a-z0-9]{9}-[a-z0-9-]+\.vercel\.app$/.test(origin.slice(prefix.length))) {
        return
      }
    }
    return { origin, revision: workflowSha }
  }
  if (event === 'repository_dispatch') {
    // The workflow SHA belongs to the default branch for repository_dispatch.
    const result = vercel.safeParse(payload)
    if (!result.success)
      return
    const origin = hostedOrigin(result.data.client_payload.url, true)
    if (origin)
      return { origin, revision: result.data.client_payload.git.sha }
  }
}

const record = z.object({
  type: z.literal('preview'),
  version: z.literal(1),
  worker_name: z.string().min(1),
  deployment_id: z.string().regex(/^[a-f0-9]{8}(?:-|$)/),
  deployment_urls: z.array(z.string()),
})

export function wranglerPreview(text: string) {
  let events: unknown[]
  try {
    events = text.split('\n').filter(line => line.trim()).map(line => JSON.parse(line))
  }
  catch {
    return undefined
  }
  const previews = events.filter(item => item && typeof item === 'object' && 'type' in item && item.type === 'preview')
  if (previews.length !== 1)
    return
  const result = record.safeParse(previews[0])
  if (!result.success)
    return
  const { deployment_id: id, worker_name: worker, deployment_urls: urls } = result.data
  const matches = urls.map(url => hostedOrigin(url.startsWith('https://')
    ? url
    : `https://${url}`))
    .filter(origin => origin?.startsWith(`https://${id.slice(0, 8)}-${worker}.`) && origin.endsWith('.workers.dev'))
  return matches.length === 1
    ? matches[0]
    : undefined
}
