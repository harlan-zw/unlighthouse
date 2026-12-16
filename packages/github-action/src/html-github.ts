export type Request = (path: string, method?: string, body?: string) => Promise<unknown>

export type GitHubApi = (path: string, method?: string, data?: object) => Promise<unknown>

export function githubRequest(repository: string, token: string, api?: string): Request {
  const send = githubApi(repository, token, api)
  return (path, method, body) => send(path, method, body === undefined
    ? undefined
    : { body })
}

export function githubApi(repository: string, token: string, api = 'https://api.github.com'): GitHubApi {
  return async (path, method = 'GET', body) => {
    const response = await fetch(`${api}/repos/${repository}${path}`, {
      method,
      redirect: 'error',
      headers: {
        'authorization': `Bearer ${token}`,
        'content-type': 'application/json',
        'accept': 'application/vnd.github+json',
        'user-agent': 'Unlighthouse',
      },
      body: body
        ? JSON.stringify(body)
        : undefined,
      signal: AbortSignal.timeout(10000),
    })
    if (!response.ok)
      throw new Error(`GitHub returned HTTP ${response.status} for ${method} ${path}.`)
    return response.json()
  }
}

interface Ref { sha: string, repo: { full_name: string } | null }
interface Pull { number: number, state: string, head: Ref, base: Ref }

export function currentPull(pr: Pull, repository: string, revision: string) {
  return pr.state === 'open' && pr.head.sha === revision && pr.head.repo?.full_name === repository
    && pr.base.repo?.full_name === repository && /^[a-f0-9]{40}$/.test(pr.base.sha)
    && Number.isSafeInteger(pr.number) && pr.number > 0
}

export async function findPull(repository: string, revision: string, request: Request) {
  if (!/^[a-f0-9]{40}$/.test(revision))
    return
  const pulls = await request(`/commits/${revision}/pulls?per_page=100`) as Pull[]
  if (pulls.length >= 100)
    return
  const matches = pulls.filter(pr => currentPull(pr, repository, revision))
  if (matches.length === 1)
    return { number: matches[0]!.number, base: matches[0]!.base.sha, revision }
}
