import process from 'node:process'
import { getHeapStatistics } from 'node:v8'
import { isMainThread } from 'node:worker_threads'

const TWO_GIB = 2 * 1024 ** 3

// Use Node's default libuv pool. Extra workers keep native allocations resident
// between routes. An explicit UV_THREADPOOL_SIZE still takes precedence.
export function tuneScanMemory() {
  // Only replace a plain Node process. Never replay preloads, debugger flags
  // or IPC setup. The V8 flag in execArgv also prevents a second restart.
  if (!isMainThread || process.execArgv.length || process.env.NODE_OPTIONS || process.send)
    return
  if (!['linux', 'darwin'].includes(process.platform) || !process.execve)
    return
  // Starting Node again costs more than it saves for a single URL.
  const args = process.argv.slice(2)
  for (const [index, arg] of args.entries()) {
    if (['--help', '-h', '--version', '-v'].includes(arg))
      return
    if (arg === '--urls' && !args[index + 1]?.includes(','))
      return
    if (arg.startsWith('--urls=') && !arg.includes(','))
      return
  }

  // Leave small heaps alone. Larger heaps can reserve much more space than
  // the short-lived objects from a batch of route reports need.
  if (getHeapStatistics().heap_size_limit <= TWO_GIB)
    return

  process.execve(process.execPath, [
    process.execPath,
    '--max-semi-space-size=8',
    ...process.argv.slice(1),
  ])
}
