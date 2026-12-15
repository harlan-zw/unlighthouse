import { setTimeout as delay } from 'node:timers/promises'

// Only accept a trusted deployment origin. Paths come from the same static
// route parser used for build output. Never chase redirects to another build.
export function parsePreviewOrigin(input: string) {
  const url = URL.parse(input)
  const local = url && ['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname)
  if (!url || (url.protocol !== 'https:' && !(url.protocol === 'http:' && local))
    || url.username || url.password || url.href !== `${url.origin}/`) {
    throw new Error('Provide an HTTPS preview origin or a local HTTP server. Set page paths separately.')
  }
  return url.origin
}

const maxBytes = 4 * 1024 * 1024
type Preview = { html: string } | { reason: string }

async function readHtml(response: Response): Promise<Preview> {
  if (!/^text\/html(?:\s*;|$)/i.test(response.headers.get('content-type') ?? '') || !response.body) {
    await response.body?.cancel()
    return { reason: 'Expected an HTML response' }
  }
  const chunks: Uint8Array[] = []
  let size = 0
  for await (const chunk of response.body) {
    size += chunk.byteLength
    if (size > maxBytes)
      return { reason: 'HTML exceeds 4 MiB' }
    chunks.push(chunk)
  }
  const html = Buffer.concat(chunks).toString('utf8')
  return html.trim()
    ? { html }
    : { reason: 'Empty HTML response' }
}

export async function readPreview(origin: string, path: string): Promise<Preview> {
  const signal = AbortSignal.timeout(12000)
  let reason = 'Preview did not respond'
  for (const wait of [0, 500, 1000, 2000, 4000]) {
    if (wait)
      await delay(wait)
    if (signal.aborted)
      break
    try {
      const response = await fetch(origin + path, {
        redirect: 'manual',
        headers: { accept: 'text/html' },
        signal,
      })
      if (response.status === 200)
        return await readHtml(response)
      await response.body?.cancel()
      reason = `HTTP ${response.status}`
      if (![502, 503, 504].includes(response.status))
        break
    }
    catch (error) {
      if (!(error instanceof TypeError) && !signal.aborted)
        throw error
      reason = 'Could not reach the preview'
    }
  }
  return {
    reason: signal.aborted ? 'Preview timed out' : reason,
  }
}
