import type { Logger, Storage } from '@unlighthouse/contracts'
import type { UnlighthouseConfig } from '@unlighthouse/contracts/config'
import type { HookMap } from '@unlighthouse/contracts/hooks'
import type { Hookable } from 'hookable'
import { parseScanId } from '@unlighthouse/contracts'
import { scanCrux } from '@unlighthouse/contracts/drizzle'
import { fetchCruxHistory, getSiteOrigin } from '@unlighthouse/core/auditors/crux'
import { DEFAULT_CRUX_PROXY_URL, fetchCruxProxyOrigin, isPublicCruxHost } from '@unlighthouse/core/packs'
import { pruneScans } from '@unlighthouse/core/runtime'
import { asDrizzleDatabase } from '@unlighthouse/core/storage/drizzle'
import { and, eq } from 'drizzle-orm'
import { resolveCruxApiKey } from '../../cli/util'

export interface HistorySubscriberDeps {
  config: UnlighthouseConfig
  storage: Storage
  hooks: Hookable<HookMap>
  logger?: Logger
  env?: NodeJS.ProcessEnv
}

async function writeScanManifest(storage: Storage, scanId: string): Promise<void> {
  const parsedScanId = parseScanId(scanId)
  const scan = await storage.scans.get(parsedScanId)
  const list = await storage.routes.listForScan(parsedScanId, { pageSize: 10_000 })
  const manifest = {
    scanId,
    site: scan?.site ?? null,
    device: scan?.device ?? null,
    status: scan?.status ?? null,
    startedAt: scan?.startedAt ?? null,
    completedAt: scan?.completedAt ?? null,
    summary: scan?.summary ?? null,
    routes: list.items.map(r => ({
      path: r.path,
      url: r.url,
      score: r.scorePerformance,
      lhrBlobKey: r.lhrBlobKey,
      reportBlobKey: r.reportBlobKey ?? null,
    })),
  }
  const key = `scans/${scanId}/manifest.json`
  const bytes = new TextEncoder().encode(JSON.stringify(manifest, null, 2))
  await storage.blobs.put(key, bytes)
}

/**
 * Post-scan history subscriber — CLI-host-only enrichment.
 *
 * Scan finalization proper (aggregating `scan.summary` from the persisted
 * routes and writing the pack auto-runs) is core-owned: `finalizeScan`
 * (`@unlighthouse/core` `scan/route-audit.ts`) runs it before it emits
 * `scan:complete`, so every host — CLI, Cloudflare `ScanRunnerDO`, custom —
 * gets identical summary + pack rows (D-035). This subscriber only adds the
 * two enrichments that are genuinely CLI/Node-bound and that no host but the
 * local dashboard needs:
 *
 *  - a per-scan `manifest.json` blob (LHCI-compatible directory descriptor);
 *  - CrUX phone/desktop field-data snapshots (needs a raw drizzle handle;
 *    memory / D1 hosts skip persistence).
 *
 * cancelled/error are no-ops (core's terminal handler already set the row).
 *
 * Idempotent under repeated registration: hosts construct one subscriber per
 * host instance; the host's hookable bus is per-host so no module-level guard
 * is needed.
 */
export function historySubscriber(deps: HistorySubscriberDeps): void {
  const { hooks, config, storage, logger, env = process.env } = deps

  hooks.hook('scan:complete', async ({ scanId }) => {
    logger?.debug?.(`Writing history enrichment for scan: ${scanId}`)

    const scan = await storage.scans.get(parseScanId(scanId)).catch((err: unknown) => {
      logger?.warn?.(`Failed to load scan ${scanId} for history enrichment: ${err}`)
      return null
    })

    // Per-scan manifest.json — LHCI-compatible directory descriptor. Lists
    // every route + the scan summary so external tooling can ingest a folder
    // of scans without touching the SQLite database.
    await writeScanManifest(storage, scanId).catch((err: unknown) => {
      logger?.warn?.(`Failed to write manifest: ${err}`)
    })

    // D-044: auto-prune scan history when a retention policy is configured.
    // Non-fatal — retention is best-effort housekeeping, never a reason to fail
    // a completed scan. `pruneScans` is pure over the Storage port, so the CLI
    // host gets the same behaviour agents reach via `history.prune`.
    const retention = config.retention
    if (retention && (retention.maxScansPerSite != null || retention.maxAgeDays != null)) {
      await pruneScans(storage, retention)
        .then((res) => {
          if (res.totalScansDeleted > 0)
            logger?.info?.(`Retention: pruned ${res.totalScansDeleted} scan(s), ${res.totalBlobsDeleted} blob(s)`)
        })
        .catch((err: unknown) => {
          logger?.warn?.(`Retention prune failed: ${err}`)
        })
    }

    const cruxApiKey = resolveCruxApiKey(config, env)
    const cruxProxyUrl = env.UNLIGHTHOUSE_CRUX_PROXY_URL === 'false'
      ? undefined
      : (env.UNLIGHTHOUSE_CRUX_PROXY_URL || DEFAULT_CRUX_PROXY_URL)
    const targetSite = scan?.site || config.site

    if (targetSite && targetSite !== 'http://localhost') {
      const origin = getSiteOrigin(targetSite)
      const hostname = new URL(origin).hostname
      const host = new URL(origin).host
      const db = storage.db
        ? asDrizzleDatabase(storage.db)
        : null

      const persistCruxSeries = async (formFactor: 'PHONE' | 'DESKTOP', series: { lcp: unknown[], inp: unknown[], cls: unknown[] }) => {
        if (!series.lcp.length && !series.inp.length && !series.cls.length)
          return
        if (!db)
          return // memory / D1 — no CrUX persistence in v1.0.
        await db.delete(scanCrux)
          .where(and(eq(scanCrux.scanId, scanId), eq(scanCrux.formFactor, formFactor)))
        await db.insert(scanCrux).values({
          scanId,
          hostname: host,
          formFactor,
          seriesJson: JSON.stringify(series),
          fetchedAt: new Date(),
        })
      }

      if (cruxApiKey) {
        await Promise.allSettled((['PHONE', 'DESKTOP'] as const).map(async (formFactor) => {
          try {
            const series = await fetchCruxHistory({ apiKey: cruxApiKey, origin, formFactor })
            await persistCruxSeries(formFactor, series)
          }
          catch (err: unknown) {
            logger?.warn?.(`CrUX fetch failed (${formFactor}): ${err instanceof Error
              ? err.message
              : String(err)}`)
          }
        }))
      }
      else if (cruxProxyUrl && isPublicCruxHost(hostname)) {
        try {
          const res = await fetchCruxProxyOrigin(hostname, cruxProxyUrl)
          if (res)
            await persistCruxSeries('PHONE', res.series)
        }
        catch (err: unknown) {
          logger?.warn?.(`CrUX proxy fetch failed (${hostname}): ${err instanceof Error
            ? err.message
            : String(err)}`)
        }
      }
    }
  })
}
