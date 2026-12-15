import { readFile } from 'node:fs/promises'
import { updateComment, updatePreviewComment } from './comment.ts'
import { vercelProject } from './html-comparison.ts'
import { githubRequest } from './html-github.ts'

async function main() {
  const env = process.env
  const repository = env.GITHUB_REPOSITORY!
  const request = githubRequest(repository, env.GITHUB_TOKEN!, env.GITHUB_API_URL)
  const run = env.GITHUB_RUN_ID!
  if (env.GITHUB_EVENT_NAME === 'deployment_status') {
    const event = JSON.parse(await readFile(env.GITHUB_EVENT_PATH!, 'utf8'))
    const { deployment, deployment_status: status } = event
    const sha = env.GITHUB_SHA!
    if (deployment.sha !== sha || deployment.production_environment !== false || status.state !== 'success'
      || deployment.creator?.login !== 'vercel[bot]' || status.creator?.login !== 'vercel[bot]') {
      return
    }
    const project = vercelProject(status.environment_url)?.project
    if (!project || !['Preview', `Preview – ${project}`].includes(deployment.environment))
      return
    return updatePreviewComment({ repository, sha, run, project }, env.REPORT!, request)
  }
  return updateComment({
    repository,
    number: Number(env.PR_NUMBER),
    sha: env.HEAD_SHA!,
    run,
  }, env.REPORT!, request)
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
