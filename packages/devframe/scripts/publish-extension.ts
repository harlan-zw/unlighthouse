// Uploads the extension zip to the Chrome Web Store and submits it for review.
// The release workflow runs it with a short-lived access token from Google's
// keyless GitHub Actions auth. Usage:
//   CWS_ACCESS_TOKEN=… CWS_PUBLISHER_ID=… CWS_ITEM_ID=… node scripts/publish-extension.ts extension.zip

import { readFile } from 'node:fs/promises'
import process from 'node:process'

const API = 'https://chromewebstore.googleapis.com'

export interface PublishOptions {
  token: string
  publisherId: string
  itemId: string
  zip: Uint8Array<ArrayBuffer>
  fetch?: typeof globalThis.fetch
  sleep?: (ms: number) => Promise<void>
  /** How many times to poll an upload the store is still processing. */
  pollAttempts?: number
}

export type PublishResult
  = | { _tag: 'Submitted', version: string | null, state: string | null }
    /** A submission is already under review. Publishing would need the dashboard's Cancel review first. */
    | { _tag: 'ReviewPending', version: string | null }
    | { _tag: 'Failed', step: 'status' | 'upload' | 'publish', message: string }

async function readJson(response: Response): Promise<any> {
  const text = await response.text()
  try {
    return JSON.parse(text)
  }
  catch {
    return {
      error: {
        message: text.slice(0, 300),
      },
    }
  }
}

function failure(step: 'status' | 'upload' | 'publish', response: Response, body: any): PublishResult {
  return { _tag: 'Failed', step, message: `HTTP ${response.status}: ${body?.error?.message ?? 'no message'}` }
}

export async function publishExtension(options: PublishOptions): Promise<PublishResult> {
  const fetch = options.fetch ?? globalThis.fetch
  const sleep = options.sleep ?? (ms => new Promise(resolve => setTimeout(resolve, ms)))
  const item = `publishers/${options.publisherId}/items/${options.itemId}`
  const headers = { Authorization: `Bearer ${options.token}` }

  const fetchStatus = async (): Promise<{ response: Response, body: any }> => {
    const response = await fetch(`${API}/v2/${item}:fetchStatus`, { headers })
    return { response, body: await readJson(response) }
  }

  const before = await fetchStatus()
  if (!before.response.ok)
    return failure('status', before.response, before.body)
  if (before.body.submittedItemRevisionStatus)
    return { _tag: 'ReviewPending', version: null }

  const upload = await fetch(`${API}/upload/v2/${item}:upload`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/zip' },
    body: options.zip,
  })
  const uploaded = await readJson(upload)
  if (!upload.ok)
    return failure('upload', upload, uploaded)
  let state: string = uploaded.uploadState
  for (let attempt = 0; state === 'IN_PROGRESS' && attempt < (options.pollAttempts ?? 30); attempt++) {
    await sleep(2000)
    const status = await fetchStatus()
    if (!status.response.ok)
      return failure('status', status.response, status.body)
    state = status.body.lastAsyncUploadState
  }
  if (state !== 'SUCCEEDED')
    return { _tag: 'Failed', step: 'upload', message: `The store reports the upload as ${state}. A version that is not higher than the last upload fails here.` }

  const publish = await fetch(`${API}/v2/${item}:publish`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ publishType: 'DEFAULT_PUBLISH' }),
  })
  const published = await readJson(publish)
  if (!publish.ok)
    return failure('publish', publish, published)
  return { _tag: 'Submitted', version: uploaded.crxVersion ?? null, state: published.state ?? null }
}

async function main(): Promise<void> {
  const [path] = process.argv.slice(2)
  const { CWS_ACCESS_TOKEN: token, CWS_PUBLISHER_ID: publisherId, CWS_ITEM_ID: itemId } = process.env
  if (!path || !token || !publisherId || !itemId) {
    console.error('Usage: CWS_ACCESS_TOKEN=… CWS_PUBLISHER_ID=… CWS_ITEM_ID=… node scripts/publish-extension.ts extension.zip')
    process.exit(2)
  }
  const result = await publishExtension({
    token,
    publisherId,
    itemId,
    zip: await readFile(path),
  })
  switch (result._tag) {
    case 'Submitted':
      console.log(`Submitted ${result.version ?? 'the new version'} for review (${result.state ?? 'state unknown'}). It publishes when it passes.`)
      return
    case 'ReviewPending':
      console.error('A submission is already under review. Wait for it, or select Cancel review in the dashboard, then rerun this job.')
      process.exit(1)
      break
    case 'Failed':
      console.error(`Chrome Web Store ${result.step} failed: ${result.message}`)
      process.exit(1)
  }
}

if (import.meta.main)
  await main()
