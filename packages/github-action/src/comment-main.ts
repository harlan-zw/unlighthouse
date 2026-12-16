import { readFile } from 'node:fs/promises'
import { artifactPublisher } from './artifact.ts'
import { updateComment, updatePreviewComment } from './comment.ts'
import { confirmDispatch } from './html-comparison.ts'
import { githubRequest } from './html-github.ts'

async function main() {
  const env = process.env
  const repository = env.GITHUB_REPOSITORY!
  const request = githubRequest(repository, env.GITHUB_TOKEN!, env.GITHUB_API_URL)
  const run = env.GITHUB_RUN_ID!
  const publish = env.ARTIFACT === 'true'
    ? artifactPublisher(repository, env.GITHUB_TOKEN!, env.GITHUB_API_URL)
    : undefined
  if (env.GITHUB_EVENT_NAME === 'repository_dispatch') {
    const event = JSON.parse(await readFile(env.GITHUB_EVENT_PATH!, 'utf8'))
    const preview = await confirmDispatch(event, env.GITHUB_REF!, request)
    if (!preview)
      return
    return updatePreviewComment({ repository, ...preview, run, publish }, env.REPORT!, request)
  }
  if (env.GITHUB_EVENT_NAME !== 'pull_request')
    return
  return updateComment({
    repository,
    number: Number(env.PR_NUMBER),
    sha: env.HEAD_SHA!,
    base: env.BASE_SHA,
    publish,
    run,
  }, env.REPORT!, request)
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
