// D-042: a serial lane over the audit pool. Tasks submitted through `run` are
// chained tail-to-head so at most ONE executes at a time, regardless of how
// many worker threads the pool has. Used by the local auditor to serialize
// perf-category audits (which contend for CPU and contaminate TBT/LCP/SI when
// run in parallel) while non-perf categories still dispatch straight to the
// pool and sweep in parallel.
//
// This is the driver-side realization of the "serial perf lane": it gates
// dispatch into the pool rather than living inside tinypool, which keeps the
// pool itself lane-agnostic and the behaviour trivially testable.

export interface SerialLaneRunOptions {
  signal?: AbortSignal
  onAbort?: (signal: AbortSignal) => Error
}

export interface SerialLane {
  /**
   * Run `fn` after every previously-submitted lane task settles. At most one
   * lane task runs at a time. A rejection does not wedge the lane — later tasks
   * still run once the failed one settles.
   *
   * When `opts.signal` aborts while a task is waiting in the queue, it is
   * removed and rejected immediately without waiting for the active task.
   */
  run: <T>(fn: () => Promise<T>, opts?: SerialLaneRunOptions) => Promise<T>
}

function abortError(signal: AbortSignal, onAbort?: (signal: AbortSignal) => Error): Error {
  if (onAbort)
    return onAbort(signal)
  return signal.reason instanceof Error
    ? signal.reason
    : new Error(String(signal.reason ?? 'Aborted'))
}

export function createSerialLane(): SerialLane {
  let active = false
  const queue: Array<() => void> = []

  const pump = (): void => {
    if (active)
      return
    const next = queue.shift()
    if (!next)
      return
    active = true
    next()
  }

  return {
    run<T>(fn: () => Promise<T>, opts?: SerialLaneRunOptions): Promise<T> {
      const signal = opts?.signal
      if (signal?.aborted)
        return Promise.reject(abortError(signal, opts?.onAbort))

      return new Promise<T>((resolve, reject) => {
        let settled = false
        let onAbortListener: (() => void) | undefined

        const cleanup = () => {
          if (signal && onAbortListener) {
            signal.removeEventListener('abort', onAbortListener)
            onAbortListener = undefined
          }
        }

        const start = () => {
          cleanup()
          if (settled) {
            active = false
            pump()
            return
          }
          if (signal?.aborted) {
            settled = true
            reject(abortError(signal, opts?.onAbort))
            active = false
            pump()
            return
          }
          let taskPromise: Promise<T>
          try {
            taskPromise = fn()
          }
          catch (err) {
            settled = true
            reject(err)
            active = false
            pump()
            return
          }
          taskPromise.then(
            (value) => {
              settled = true
              resolve(value)
            },
            (err) => {
              settled = true
              reject(err)
            },
          ).finally(() => {
            active = false
            pump()
          })
        }

        if (!active && queue.length === 0) {
          active = true
          start()
          return
        }

        if (signal) {
          onAbortListener = () => {
            if (settled)
              return
            settled = true
            const idx = queue.indexOf(start)
            if (idx !== -1)
              queue.splice(idx, 1)
            cleanup()
            reject(abortError(signal, opts?.onAbort))
          }
          signal.addEventListener('abort', onAbortListener, { once: true })
        }

        queue.push(start)
      })
    },
  }
}
