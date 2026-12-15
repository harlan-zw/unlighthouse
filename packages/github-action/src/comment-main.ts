import { readFile } from 'node:fs/promises'
import { updateComment, updatePreviewComment } from './comment.ts'
import { confirmDispatch } from './html-comparison.ts'
import { githubRequest } from './html-github.ts'

async function main() {
  const env = process.env
  const repository = env.GITHUB_REPOSITORY!
  const request = githubRequest(repository, env.GITHUB_TOKEN!, env.GITHUB_API_URL)
  const run = env.GITHUB_RUN_ID!
  const attempt = env.GITHUB_RUN_ATTEMPT
  if (env.GITHUB_EVENT_NAME === 'repository_dispatch') {
    const event = JSON.parse(await readFile(env.GITHUB_EVENT_PATH!, 'utf8'))
    const preview = await confirmDispatch(event, env.GITHUB_REF!, request)
    if (!preview)
      return
    return updatePreviewComment({ repository, ...preview, run, attempt }, env.REPORT!, request)
  }
  if (env.GITHUB_EVENT_NAME !== 'pull_request')
    return
  return updateComment({
    repository,
    number: Number(env.PR_NUMBER),
    sha: env.HEAD_SHA!,
    run,
    attempt,
  }, env.REPORT!, request)
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
