import type { UnlighthouseRouteReport } from '@unlighthouse/contracts'
import type { ReporterConfig } from './types'
import { readFile } from 'node:fs/promises'
import { assertLighthouseResult } from '@unlighthouse/core/report'
import { handleError } from '../cli/errors'
import { downloadDependencies } from '../runtime-download'

export async function reportLighthouseServer(
  reports: UnlighthouseRouteReport[],
  { lhciBuildToken, lhciHost, lhciAuth }: ReporterConfig,
  loadLighthouseResult: (report: UnlighthouseRouteReport) => Promise<unknown> = async report =>
    JSON.parse(await readFile(`${report.artifactPath}/lighthouse.json`, 'utf8')),
): Promise<void> {
  if (!lhciBuildToken || !lhciHost) {
    handleError('Lighthouse CI server reporting requires lhciHost and lhciBuildToken.')
    return
  }

  try {
    const resolve = await downloadDependencies(['@lhci/utils'])
    const { default: ApiClient } = await import(resolve('@lhci/utils/src/api-client.js')) as typeof import('@lhci/utils/src/api-client.js')
    const { getAncestorHash, getAuthor, getAvatarUrl, getCommitMessage, getCommitTime, getCurrentBranch, getCurrentHash, getExternalBuildUrl } = await import(resolve('@lhci/utils/src/build-context.js')) as typeof import('@lhci/utils/src/build-context.js')
    const api = new ApiClient({
      fetch,
      rootURL: lhciHost,
      basicAuth: (typeof lhciAuth === 'string' && lhciAuth.includes(':'))
        ? { username: lhciAuth.split(':')[0], password: lhciAuth.split(':')[1] }
        : undefined,
    })
    api.setBuildToken(lhciBuildToken)
    const project = await api.findProjectByToken(lhciBuildToken)
    const baseBranch = project.baseBranch || 'master'
    const hash = getCurrentHash()
    const branch = getCurrentBranch()
    const ancestorHash = getAncestorHash('HEAD', baseBranch)
    const build = await api.createBuild({
      projectId: project.id,
      lifecycle: 'unsealed',
      hash,
      branch,
      ancestorHash,
      commitMessage: getCommitMessage(hash),
      author: getAuthor(hash),
      avatarUrl: getAvatarUrl(hash),
      externalBuildUrl: getExternalBuildUrl(),
      runAt: new Date().toISOString(),
      committedAt: getCommitTime(hash),
      ancestorCommittedAt: ancestorHash
        ? getCommitTime(ancestorHash)
        : undefined,
    })

    for (const report of reports) {
      const raw = await loadLighthouseResult(report)
      const lighthouseResult = assertLighthouseResult(raw)

      await api.createRun({
        projectId: project.id,
        buildId: build.id,
        representative: false,
        url: lighthouseResult.finalUrl || report.route.url,
        lhr: JSON.stringify(lighthouseResult),
      })
    }
    await api.sealBuild(build.projectId, build.id)
  }
  catch (e) {
    handleError(e)
  }
}
