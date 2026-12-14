/**
 * Headless Chrome boot smoke test for the built `@unlighthouse/ui` static SPA.
 *
 * Serves `packages/ui/.output/public` on an ephemeral localhost port, loads `/`
 * in headless Chrome over native CDP, and fails if any uncaught runtime exception
 * occurs or `#__nuxt` does not mount. Catches circular chunk initialization bugs
 * (e.g. Rolldown/Vite code-splitting regressions) before deploy.
 */
import type { AddressInfo } from 'node:net'
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { extname, join, resolve } from 'node:path'
import process from 'node:process'

const UI_PUBLIC_DIR = resolve(import.meta.dirname, '../.output/public')

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
}

function findChromeExecutable(): string {
  const candidates = [
    process.env.CHROME_PATH,
    process.env.RIPLH_CHROME_PATH,
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ]
  for (const candidate of candidates) {
    if (candidate && existsSync(candidate))
      return candidate
  }
  throw new Error('No Chrome executable found for UI SPA boot smoke test.')
}

async function waitForDevToolsWsUrl(proc: ReturnType<typeof spawn>, timeoutMs = 30_000): Promise<string> {
  return await new Promise<string>((resolveUrl, rejectUrl) => {
    let stderrBuf = ''
    let settled = false
    const timer = setTimeout(() => {
      if (settled)
        return
      settled = true
      proc.kill('SIGKILL')
      rejectUrl(new Error(`Timed out waiting for Chrome DevTools endpoint: ${stderrBuf.trim().slice(-400)}`))
    }, timeoutMs)

    const onData = (chunk: Buffer | string) => {
      stderrBuf += typeof chunk === 'string'
        ? chunk
        : chunk.toString('utf8')
      const match = stderrBuf.match(/DevTools listening on (ws:\/\/\S+)/)
      if (match?.[1] && !settled) {
        settled = true
        clearTimeout(timer)
        proc.stderr?.off('data', onData)
        proc.stderr?.resume()
        resolveUrl(match[1])
      }
    }

    proc.once('exit', (code) => {
      if (settled)
        return
      settled = true
      clearTimeout(timer)
      rejectUrl(new Error(`Chrome exited prematurely with code ${code}: ${stderrBuf.trim().slice(-400)}`))
    })
    proc.once('error', (err) => {
      if (settled)
        return
      settled = true
      clearTimeout(timer)
      rejectUrl(err)
    })
    proc.stderr?.on('data', onData)
  })
}

async function main() {
  if (!existsSync(join(UI_PUBLIC_DIR, 'index.html')))
    throw new Error(`Missing built UI SPA at ${UI_PUBLIC_DIR}. Run pnpm --filter @unlighthouse/ui build first.`)

  const server = createServer((req, res) => {
    const reqPath = (req.url || '/').split('?')[0] || '/'
    const candidate = resolve(UI_PUBLIC_DIR, `.${reqPath === '/'
      ? '/index.html'
      : reqPath}`)
    const safeFile = candidate.startsWith(UI_PUBLIC_DIR) && existsSync(candidate) && !statSync(candidate).isDirectory()
      ? candidate
      : join(UI_PUBLIC_DIR, 'index.html')
    res.writeHead(200, { 'content-type': MIME_TYPES[extname(safeFile)] || 'application/octet-stream' })
    res.end(readFileSync(safeFile))
  })

  await new Promise<void>(resolveListen => server.listen(0, '127.0.0.1', () => resolveListen()))
  const { port: httpPort } = server.address() as AddressInfo

  const profileDir = mkdtempSync(join(tmpdir(), 'unlighthouse-ui-smoke-'))
  const chromePath = findChromeExecutable()
  const proc = spawn(chromePath, [
    '--headless=new',
    '--remote-debugging-port=0',
    `--user-data-dir=${profileDir}`,
    '--no-sandbox',
    '--disable-gpu',
    '--disable-dev-shm-usage',
    'about:blank',
  ], {
    stdio: ['ignore', 'ignore', 'pipe'],
  })

  try {
    const wsUrl = await waitForDevToolsWsUrl(proc)
    const devToolsPort = new URL(wsUrl).port
    const targets = await (await fetch(`http://127.0.0.1:${devToolsPort}/json/list`)).json() as Array<{ type: string, webSocketDebuggerUrl?: string }>
    const pageWsUrl = targets.find(t => t.type === 'page')?.webSocketDebuggerUrl
    if (!pageWsUrl)
      throw new Error('Could not find Chrome page DevTools target.')

    const ws = new WebSocket(pageWsUrl)
    await new Promise<void>((resolveOpen, rejectOpen) => {
      ws.addEventListener('open', () => resolveOpen(), { once: true })
      ws.addEventListener('error', err => rejectOpen(err), { once: true })
    })

    let nextId = 0
    const pending = new Map<number, { resolve: (val: any) => void, reject: (err: Error) => void }>()
    const exceptions: string[] = []

    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(String(event.data))
      if (msg.id && pending.has(msg.id)) {
        const entry = pending.get(msg.id)!
        pending.delete(msg.id)
        if (msg.error)
          entry.reject(new Error(msg.error.message))
        else
          entry.resolve(msg.result)
      }
      else if (msg.method === 'Runtime.exceptionThrown') {
        const desc = msg.params?.exceptionDetails?.exception?.description
          || msg.params?.exceptionDetails?.text
          || 'Unknown uncaught exception'
        exceptions.push(String(desc))
      }
    })

    const send = (method: string, params: Record<string, unknown> = {}) => new Promise<any>((resolveCmd, rejectCmd) => {
      const id = ++nextId
      pending.set(id, { resolve: resolveCmd, reject: rejectCmd })
      ws.send(JSON.stringify({ id, method, params }))
    })

    await send('Page.enable')
    await send('Runtime.enable')
    await send('Page.navigate', { url: `http://127.0.0.1:${httpPort}/` })

    let mountedHtmlLen = 0
    let title = ''
    for (let attempt = 0; attempt < 60; attempt++) {
      if (exceptions.length > 0)
        break
      await new Promise(r => setTimeout(r, 150))
      const evalRes = await send('Runtime.evaluate', {
        expression: 'JSON.stringify({ len: document.getElementById("__nuxt")?.innerHTML?.length || 0, title: document.title })',
        returnByValue: true,
      })
      const parsed = JSON.parse(evalRes.result.value) as { len: number, title: string }
      mountedHtmlLen = parsed.len
      title = parsed.title
      if (mountedHtmlLen >= 200)
        break
    }

    ws.close()

    if (exceptions.length > 0)
      throw new Error(`Uncaught JS exception(s) while booting static UI SPA:\n${exceptions.join('\n')}`)
    if (mountedHtmlLen < 200)
      throw new Error(`Static UI SPA did not mount inside #__nuxt (innerHTML length=${mountedHtmlLen}, title=${JSON.stringify(title)})`)

    console.log(`UI SPA boot smoke passed: mounted ${mountedHtmlLen} chars (title: ${JSON.stringify(title)}, 0 exceptions)`)
  }
  finally {
    if (proc.exitCode === null) {
      proc.kill('SIGTERM')
      await new Promise<void>((resolveExit) => {
        const killTimer = setTimeout(() => {
          if (proc.exitCode === null)
            proc.kill('SIGKILL')
          resolveExit()
        }, 1_000)
        proc.once('exit', () => {
          clearTimeout(killTimer)
          resolveExit()
        })
      })
    }
    server.close()
    try {
      rmSync(profileDir, { recursive: true, force: true })
    }
    catch {
      // Best-effort removal of temp Chrome profile directory.
    }
  }
}

await main()
