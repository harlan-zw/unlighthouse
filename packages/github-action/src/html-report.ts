const routePattern = /^\/(?:[\w.-]+(?:\/[\w.-]+)*\/?)?$/
export function isRoute(path: string) {
  return routePattern.test(path) && !path.split('/').some(part => part === '.' || part === '..')
}

export const checks = { title: 'Page title', description: 'Meta description' }
export type Check = keyof typeof checks
export type Result = 'new' | 'passed' | 'existing' | 'unknown'
export interface Report {
  scanAttempt?: string
  source: 'preview' | 'build'
  profile: 'html-mobile-v1'
  complete: number
  total: number
  pages: Array<{ path: string } & Record<Check, Result>>
}
