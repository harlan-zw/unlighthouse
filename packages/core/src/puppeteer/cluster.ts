import type { UnlighthousePuppeteerCluster } from '../types'
import { Cluster } from 'puppeteer-cluster'
import { requiresChrome } from '../resolveConfig'
import { useUnlighthouse } from '../unlighthouse'

interface StaticQueueItem {
  data: any
  task: (arg: { page: any, data: any }) => Promise<any>
  resolve: (value: any) => void
  reject: (err: any) => void
}

/**
 * Lightweight in-process task runner implementing the `UnlighthousePuppeteerCluster` surface
 * so pure static `riplh` scans run with zero Chrome binary installed.
 */
function createStaticTaskCluster(maxConcurrency: number): UnlighthousePuppeteerCluster {
  const queue: StaticQueueItem[] = []
  const busy: StaticQueueItem[] = []
  const idleWaiters: Array<() => void> = []
  let allTargetCount = 0
  let errorCount = 0
  let started = false
  const startTime = Date.now()

  const notifyIdleIfReady = () => {
    if (queue.length === 0 && busy.length === 0) {
      while (idleWaiters.length)
        idleWaiters.shift()?.()
    }
  }

  const pump = () => {
    while (busy.length < maxConcurrency && queue.length > 0) {
      const item = queue.shift()!
      busy.push(item)
      started = true
      Promise.resolve()
        .then(() => item.task({ page: undefined, data: item.data }))
        .then(
          (res) => {
            const idx = busy.indexOf(item)
            if (idx !== -1)
              busy.splice(idx, 1)
            item.resolve(res)
            pump()
            notifyIdleIfReady()
          },
          (err) => {
            errorCount++
            const idx = busy.indexOf(item)
            if (idx !== -1)
              busy.splice(idx, 1)
            item.reject(err)
            pump()
            notifyIdleIfReady()
          },
        )
    }
  }

  const cluster = {
    startTime,
    get allTargetCount() { return allTargetCount },
    get errorCount() { return errorCount },
    get workersBusy() { return busy },
    get workers() { return started ? Array.from({ length: maxConcurrency }) : [] },
    workersStarting: 0,
    jobQueue: {
      size: () => queue.length,
    },
    systemMonitor: {
      getCpuUsage: () => 0,
      getMemoryUsage: () => 0,
    },
    display: {
      log() {},
      resetCursor() {},
      close() {},
    },
    execute(data: any, task: (arg: { page: any, data: any }) => Promise<any>) {
      allTargetCount++
      return new Promise((resolve, reject) => {
        queue.push({ data, task, resolve, reject })
        pump()
      })
    },
    idle() {
      if (queue.length === 0 && busy.length === 0)
        return Promise.resolve()
      return new Promise<void>(resolve => idleWaiters.push(resolve))
    },
    async close() {
      await cluster.idle()
    },
  }

  return cluster as unknown as UnlighthousePuppeteerCluster
}

/**
 * Create an instance of puppeteer-cluster, or an in-process static task cluster
 * when running pure static `riplh` scans that require no Chrome binary.
 */
export async function launchPuppeteerCluster(): Promise<UnlighthousePuppeteerCluster> {
  const { resolvedConfig } = useUnlighthouse()
  if (!requiresChrome(resolvedConfig)) {
    const concurrency = Math.max(1, resolvedConfig.puppeteerClusterOptions.maxConcurrency || 4)
    return createStaticTaskCluster(concurrency)
  }
  // @ts-expect-error untyped
  const cluster = await Cluster.launch({
    puppeteerOptions: resolvedConfig.puppeteerOptions,
    ...resolvedConfig.puppeteerClusterOptions,
  }) as unknown as UnlighthousePuppeteerCluster
  // hacky solution to mock the display which avoids spamming the console while still monitoring system stats
  cluster.display = {
    log() {},
    resetCursor() {},
    close() {},
  }
  return cluster
}
