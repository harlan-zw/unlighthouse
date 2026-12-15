import type { Request } from './html-github.ts'
import { findPull } from './html-github.ts'

interface Deployment { id: number, sha: string, environment: string, creator: { login: string } }
interface Status { environment?: string, environment_url: string, state: string, creator: { login: string } }

// The per-deployment label is the only part allowed to change.
// GitHub can report production_environment=false on Vercel production records.
export function vercelProject(origin: string) {
  const [, project, team] = /^https:\/\/([a-z0-9-]+)-[a-z0-9]{9}-([a-z0-9-]+)\.vercel\.app\/?$/.exec(origin) ?? []
  if (project && team)
    return { project, team }
}

export async function resolveComparison(repository: string, preview: { origin: string, revision: string }, request: Request) {
  const site = vercelProject(preview.origin)
  if (!site)
    return
  const pull = await findPull(repository, preview.revision, request)
  if (!pull)
    return
  const deployments = await request(`/deployments?sha=${pull.base}&per_page=100`) as Deployment[]
  const matches = deployments.filter(d => d.sha === pull.base && d.creator?.login === 'vercel[bot]'
    && (d.environment === 'Production' || d.environment === `Production – ${site.project}`))
  // Only consider the newest record. Never silently go back to an older success.
  const latest = matches[0]
  if (!latest || !Number.isSafeInteger(latest.id))
    return
  const [status] = await request(`/deployments/${latest.id}/statuses?per_page=1`) as Status[]
  if (!status || status.state !== 'success' || status.creator?.login !== 'vercel[bot]'
    || (status.environment && status.environment !== latest.environment)) {
    return
  }
  const production = vercelProject(status.environment_url)
  if (production?.project !== site.project || production.team !== site.team)
    return
  const origin = new URL(status.environment_url).origin
  if (origin !== preview.origin)
    return { ...pull, origin }
}
