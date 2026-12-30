// history.* handlers.

import type { PruneResult } from '../../scan/prune'
import type { Handler } from './types'
import { HistoryList, HistoryPrune, HistoryRescan } from '@unlighthouse/contracts/commands'
import { UnlighthouseError } from '@unlighthouse/contracts/errors'
import { normaliseDeviceMatrix } from '@unlighthouse/contracts/types/atoms'
import { aggregatePersistedScanSummary } from '../../scan/lifecycle'
import { pruneScans } from '../../scan/prune'
import { sha1Hex } from '../../util/sha1'

export const historyList: Handler<typeof HistoryList> = {
  command: HistoryList,
  async run(input, ctx) {
    const res = await ctx.storage.scans.list({
      site: input.site,
      device: input.device,
      branch: input.branch,
      page: input.page,
      pageSize: input.pageSize,
    })
    const items = await Promise.all(res.items.map(async scan => scan.status === 'complete' || scan.status === 'cancelled'
      ? { ...scan, summary: await aggregatePersistedScanSummary(ctx.storage, scan) }
      : scan))
    return HistoryList.output.parse({ ...res, items })
  },
}

export const historyRescan: Handler<typeof HistoryRescan> = {
  command: HistoryRescan,
  async run(input, ctx) {
    const source = await ctx.storage.scans.get(input.scanId)
    if (!source)
      throw new UnlighthouseError({ code: 'SCAN_NOT_FOUND', message: `scanId=${input.scanId}` })
    if (ctx.core.session())
      throw new UnlighthouseError({ code: 'ACTIVE_SCAN_CONFLICT', message: 'A scan is already in flight' })
    const site = input.overrideSite ?? source.site
    const session = ctx.core.run({
      overrides: {
        site,
        mode: source.mode,
        device: normaliseDeviceMatrix(source.summary?.devices ?? source.device),
      },
    })
    return HistoryRescan.output.parse({
      scanId: session.scanId,
      site,
      startedAt: new Date().toISOString(),
      sourceScanId: input.scanId,
    })
  },
}

/** The text that a caller sends back to delete exactly the scans in this preview. */
function confirmTextFor(preview: PruneResult): string | null {
  const scanIds = preview.deletions.map(deletion => deletion.scanId).sort()
  if (scanIds.length === 0)
    return null
  const noun = scanIds.length === 1
    ? 'scan'
    : 'scans'
  return `delete ${scanIds.length} ${noun} ${sha1Hex(scanIds.join('\n')).slice(0, 8)}`
}

// D-044: enforce retention. Merges `ctx.config.retention` with per-call
// overrides (input wins where present) and runs `pruneScans` over the Storage
// port. Without `confirm` it reports what a confirmed call deletes.
export const historyPrune: Handler<typeof HistoryPrune> = {
  command: HistoryPrune,
  async run(input, ctx) {
    const base = ctx.config.retention ?? {}
    const retention = {
      maxScansPerSite: input.maxScansPerSite ?? base.maxScansPerSite,
      maxAgeDays: input.maxAgeDays ?? base.maxAgeDays,
      keepCiBaselines: input.keepCiBaselines ?? base.keepCiBaselines,
    }
    const preview = await pruneScans(ctx.storage, retention, { dryRun: true })
    const confirm = confirmTextFor(preview)
    if (input.confirm === undefined)
      return HistoryPrune.output.parse({ ...preview, confirm })
    if (input.confirm !== confirm) {
      throw new UnlighthouseError({
        code: 'INPUT_INVALID',
        message: 'history.prune: confirm does not match the scans that this policy selects now. No scan was deleted.',
        suggestion: 'Call history.prune without confirm, read the preview, then send its confirm text with the same policy.',
      })
    }
    const result = await pruneScans(ctx.storage, retention, {
      dryRun: false,
      only: new Set(preview.deletions.map(deletion => deletion.scanId)),
    })
    return HistoryPrune.output.parse({ ...result, confirm: null })
  },
}
