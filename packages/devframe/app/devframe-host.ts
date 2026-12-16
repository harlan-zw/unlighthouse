import type { DevframeRpcClient } from 'devframe/client'
import type { AuditorContext, PageAudit, PageAuditInput, PageChannelProtocol, SourceChanges } from '../src/shared/protocol'
import type { PanelHost } from './host'
import { connectDevframe } from 'devframe/client'
import { connectPanelChannel } from 'devframe/in-page-channel'
import { CHANGES_STATE, PAGE_CHANNEL } from '../src/shared/protocol'
import { errorMessage } from './host'

/** The node side's functions, by wire name. The registry lives in `src/rpc.ts`. */
interface UnlighthouseCalls {
  'unlighthouse:get-context': () => AuditorContext
  'unlighthouse:audit-page': (input: PageAuditInput) => PageAudit
}

/**
 * The panel inside a devframe dock. Audits run on the node side over devframe
 * RPC. The page script in the app page reports the page in view.
 */
export function createDevframeHost(): PanelHost {
  const client = connectDevframe()

  async function call<K extends keyof UnlighthouseCalls>(name: K, ...args: Parameters<UnlighthouseCalls[K]>): Promise<ReturnType<UnlighthouseCalls[K]>> {
    const connected: DevframeRpcClient = await client
    const invoke = connected.call as unknown as (name: string, ...args: unknown[]) => Promise<ReturnType<UnlighthouseCalls[K]>>
    return invoke(name, ...args)
  }

  // A dock iframe or a popup. Only there can the page script answer.
  const embedded = window.parent !== window || !!window.opener

  return {
    context: () => call('unlighthouse:get-context')
      .then(context => ({ _tag: 'Ok' as const, context }))
      .catch((error: unknown) => ({
        _tag: 'Unavailable' as const,
        message: errorMessage(error),
      })),
    audit: input => call('unlighthouse:audit-page', input)
      .catch((error: unknown): PageAudit => ({
        _tag: 'Failed',
        url: input.page,
        message: errorMessage(error),
      })),
    followPage: embedded
      ? (onPage) => {
          const channel = connectPanelChannel<PageChannelProtocol>({ name: PAGE_CHANNEL, functions: {} })
          void channel.sharedState.get('location').then((state) => {
            onPage({
              ...state.value(),
            })
            state.on('updated', value => onPage({ ...value }))
          })
          return () => channel.close()
        }
      : null,
    onSourceChange: (onChange) => {
      let stopped = false
      let stop = (): void => {}
      // `-1` marks "not synced yet": the first server sync sets the baseline,
      // so only a later, higher count is a new hot update.
      void client.then(connected => connected.sharedState.get<SourceChanges>(CHANGES_STATE, {
        initialValue: { count: -1 },
      })).then((state) => {
        if (stopped)
          return
        let seen = state.value().count
        stop = state.on('updated', (next) => {
          if (seen < 0) {
            seen = next.count
            return
          }
          if (next.count > seen) {
            seen = next.count
            onChange()
          }
        })
      }).catch(() => {
        // A host without hot updates has no such state. The panel audits on navigation only.
      })
      return () => {
        stopped = true
        stop()
      }
    },
    devices: true,
    typedPages: true,
    requestAccess: null,
  }
}
