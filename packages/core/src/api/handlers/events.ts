// events.* handlers — streaming AsyncGenerators.

import type { CommandOutput } from '@unlighthouse/contracts/commands'
import type { HookEvent } from '@unlighthouse/contracts/hooks'
import type { Handler } from './types'
import { EventsSubscribe, EventsTail } from '@unlighthouse/contracts/commands'
import { UnlighthouseError } from '@unlighthouse/contracts/errors'
import { parseHookEvent } from '@unlighthouse/contracts/hooks'
import { gunzipSync } from 'fflate'

function makeFilter(events?: string[]) {
  if (!events?.length)
    return () => true
  const set = new Set(events)
  return (e: HookEvent) => set.has(e.event)
}

// INTERNAL: not used by the UI; kept for backwards compatibility and test coverage.
export const eventsSubscribe: Handler<typeof EventsSubscribe> = {
  command: EventsSubscribe,
  run(input, ctx) {
    const filter = makeFilter(input.events)
    async function* gen(): AsyncIterable<CommandOutput<typeof EventsSubscribe>> {
      const session = ctx.core.session()
      if (!session)
        return
      if (input.scanId && session.scanId !== input.scanId)
        return
      // Replay buffered events first (subject to the same event-name filter).
      if (input.replay && input.replay > 0) {
        for (const event of session.replay(input.replay)) {
          if (filter(event))
            yield EventsSubscribe.output.parse(event)
        }
      }
      for await (const event of session.events) {
        if (filter(event))
          yield EventsSubscribe.output.parse(event)
      }
    }
    return gen()
  },
}

function* decodePersistedEvents(blob: Uint8Array, filter: (event: HookEvent) => boolean) {
  const text = new TextDecoder().decode(gunzipSync(blob))
  for (const line of text.split('\n')) {
    if (!line.trim())
      continue
    const event = parseHookEvent(JSON.parse(line))
    if (filter(event))
      yield EventsTail.output.parse(event)
  }
}

export const eventsTail: Handler<typeof EventsTail> = {
  command: EventsTail,
  async run(input, ctx) {
    const filter = makeFilter(input.events)
    const blobKey = `scans/${input.scanId}/events.jsonl.gz`
    const known = ctx.core.session()?.scanId === input.scanId
      || await ctx.storage.scans.get(input.scanId) !== null
      || await ctx.storage.blobs.has(blobKey)
    if (!known)
      throw new UnlighthouseError({ code: 'SCAN_NOT_FOUND', message: `scanId=${input.scanId}` })
    async function* gen(): AsyncIterable<CommandOutput<typeof EventsTail>> {
      const blob = await ctx.storage.blobs.get(blobKey)
      if (blob) {
        yield* decodePersistedEvents(blob, filter)
        if (input.follow) {
          const session = ctx.core.session()
          if (session && session.scanId === input.scanId) {
            for await (const event of session.events) {
              if (filter(event))
                yield EventsTail.output.parse(event)
            }
          }
        }
        return
      }

      const session = ctx.core.session()
      if (session && session.scanId === input.scanId) {
        // Snapshot the buffered ring and subscribe to live events in the same
        // synchronous turn so events emitted during replay yields are not missed.
        const buffered = session.replay(10_000)
        const liveIter = input.follow
          ? session.events[Symbol.asyncIterator]()
          : null
        try {
          for (const event of buffered) {
            if (filter(event))
              yield EventsTail.output.parse(event)
          }
          if (liveIter) {
            while (true) {
              const next = await liveIter.next()
              if (next.done)
                break
              if (filter(next.value))
                yield EventsTail.output.parse(next.value)
            }
          }
        }
        finally {
          await liveIter?.return?.()
        }
        return
      }

      const flushedBlob = await ctx.storage.blobs.get(blobKey)
      if (flushedBlob)
        yield* decodePersistedEvents(flushedBlob, filter)
    }
    return gen()
  },
}
