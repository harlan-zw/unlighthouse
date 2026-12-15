import type { Request } from './html-github.ts'
import { findPull } from './html-github.ts'

interface Deployment { id: number, sha: string, environment: string, production_environment: boolean, creator: { login: string } }
interface Status { environment?: string, environment_url: string, state: string, creator: { login: string } }

// The per-deployment label is the only part allowed to change.
// GitHub can report production_environment=false on Vercel production records.
export function vercelProject(origin: string) {
  const [, project, team] = /^https:\/\/([a-z0-9-]+)-[a-z0-9]{9}-([a-z0-9-]+)\.vercel\.app\/?$/.exec(origin) ?? []
  if (project && team)
    return { project, team }
}

async function latestDeployment(sha: string, project: string, environment: 'Preview' | 'Production', request: Request) {
  const deployments = await request(`/deployments?sha=${sha}&per_page=100`) as Deployment[]
  // Only consider the newest record. Never silently go back to an older success.
  const latest = deployments.find(d => d.sha === sha && d.creator?.login === 'vercel[bot]'
    && (d.environment === environment || d.environment === `${environment} – ${project}`))
  if (!latest || !Number.isSafeInteger(latest.id))
    return
  if (environment === 'Preview' && latest.production_environment !== false)
    return
  const [status] = await request(`/deployments/${latest.id}/statuses?per_page=1`) as Status[]
  if (!status || status.state !== 'success' || status.creator?.login !== 'vercel[bot]'
    || (status.environment && status.environment !== latest.environment)) {
    return
  }
  if (vercelProject(status.environment_url)?.project === project)
    return new URL(status.environment_url).origin
}

interface Dispatch {
  action?: string
  repository?: { default_branch?: string }
  client_payload?: { git?: { sha?: string }, environment?: string, url?: string }
}

export async function confirmDispatch(event: Dispatch, ref: string, request: Request) {
  const branch = event.repository?.default_branch
  const payload = event.client_payload
  if (!branch || ref !== `refs/heads/${branch}` || event.action !== 'vercel.deployment.success' || payload?.environment !== 'preview')
    return
  const sha = payload.git?.sha
  const url = payload.url
  const site = url && vercelProject(url)
  if (!site || !sha || !/^[a-f0-9]{40}$/.test(sha))
    return
  const origin = await latestDeployment(sha, site.project, 'Preview', request)
  if (origin && origin === new URL(url).origin)
    return { project: site.project, sha }
}

export async function resolveComparison(repository: string, preview: { origin: string, revision: string }, request: Request) {
  const site = vercelProject(preview.origin)
  if (!site)
    return
  const pull = await findPull(repository, preview.revision, request)
  if (!pull)
    return
  const origin = await latestDeployment(pull.base, site.project, 'Production', request)
  if (!origin)
    return
  const production = vercelProject(origin)
  if (production?.project !== site.project || production.team !== site.team)
    return
  if (origin !== preview.origin)
    return { ...pull, origin }
}
