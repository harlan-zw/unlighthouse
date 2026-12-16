import type { Request } from './html-github.ts'
import type { Check } from './html-report.ts'
import { isRoute, keys } from './html-report.ts'

export interface Comment { id: number, body: string, user: { login: string, type: string } }

export function marker(project?: string) {
  // Keep existing comment identities when the baseline profile changes.
  return project
    ? `<!-- unlighthouse:preview:${project}:`
    : '<!-- unlighthouse:html-mobile-v1:'
}

export async function findComment(ctx: { number: number, project?: string, app?: string }, request: Request) {
  const { number, project, app } = ctx
  for (let page = 1; ; page++) {
    const comments = await request(`/issues/${number}/comments?per_page=100&page=${page}`) as Comment[]
    const match = comments.find(c => c.user?.type === 'Bot' && c.user.login === (app ?? 'github-actions[bot]') && c.body?.startsWith(marker(project)))
    if (match || comments.length < 100)
      return match
  }
}

export function readHistory(previous: Comment, project?: string) {
  const encoded = previous.body.split(' -->')[0]!.slice(marker(project).length)
  const saved = JSON.parse(Buffer.from(encoded, 'base64').toString('utf8'))
  const rows: [string, Check][] = []
  for (const [path, key] of saved.rows) {
    if (typeof path !== 'string' || !isRoute(path) || !keys.includes(key))
      throw new Error('Invalid Unlighthouse comment history.')
    rows.push([path, key])
  }
  return { run: saved.run as string, attempt: saved.attempt as string | undefined, rows }
}
