// Static (offline) client. Serves the dashboard's read commands from an
// embedded snapshot instead of an HTTP API — the data layer behind
// `--build-static`. It reuses the real, transport-agnostic command handlers
// over an in-memory storage seeded from the snapshot, so responses are
// byte-identical to the live API (it's the same handler code).
//
// Only read commands are meaningful offline. Write/streaming commands
// (scan.start, route.rescan, events.*, …) reject — a static report is a
// frozen artefact; the UI hides those controls via `useIsStatic()`.
//
// D-032 landed the browser-portability this file used to stop short of: the
// read slice reachable from here (report/*, memory storage, handlers) carries
// no node:zlib / node:crypto / node:buffer, so this module bundles cleanly into
// the Nuxt (ssr:false) build. Enforced by test/e2e/treeshake.test.ts's
// `browser-static` scenario. The build wiring is live: `build.ts` embeds
// `buildStaticSnapshot()` as `window.__unlighthouse_payload.snapshot`, `ci.ts`
// consumes `--build-static`, and `api.client.ts` swaps in `createStaticClient`
// when `window.__unlighthouse_static`.
import type { Auditor, Logger, StaticSnapshot, UnlighthouseCore } from '@unlighthouse/contracts'
import type { UnlighthouseClient } from '@unlighthouse/contracts/client'
import type { CommandName } from '@unlighthouse/contracts/commands'
import type { UnlighthouseConfig } from '@unlighthouse/contracts/config'
import type { HookMap } from '@unlighthouse/contracts/hooks'
import type { Pack } from '@unlighthouse/contracts/packs'
import type { SiteRecord, Storage } from '@unlighthouse/contracts/ports'
import type { Device, ScanRoute } from '@unlighthouse/contracts/types/atoms'
import type { PackRegistry } from '../packs/index'
import type { HandlerCtx } from './handlers'
import { commandEntries } from '@unlighthouse/contracts/commands'
import { logOperationalWarn } from '@unlighthouse/contracts/logging'
import { parseScanId } from '@unlighthouse/contracts/types/atoms'
import { createHooks } from 'hookable'
import { z } from 'zod'
import { createPackRegistry, getPack } from '../packs/index'
import { loadRouteContract, routeContractBlobKey } from '../report/route-contracts'
import { memoryStorage } from '../storage/memory'
import { createCommandExecutor, createHandlers } from './handlers'

const WRITE_REJECT_MESSAGE = 'This is a static report; live actions are unavailable offline.'

/** Packs the dashboard renders — pre-run at build time so offline pack.run hits the cache. */
export const STATIC_SNAPSHOT_PACKS = [
  'cwv',
  'insights',
  'images',
  'seo-basics',
  'a11y-quick-wins',
  'js-bundle',
  'best-practices',
  'agentic-browsing',
  'crux',
  'overview',
] as const

function originOf(url: string): string {
  try {
    return new URL(url).origin
  }
  catch (_err) {
    // Non-URL labels fall back to exact equality.
    return url
  }
}

function hostnameOf(url: string): string {
  try {
    return new URL(url).hostname || url
  }
  catch (_err) {
    // Non-URL labels fall back to the raw site string.
    return url
  }
}

/**
 * Collect everything the static client needs to serve one scan offline, by
 * reading the same storage the live API reads. Pure data-collection (plus an
 * optional pre-run of the dashboard packs so their pages render offline) — no
 * fs, no client copy; build.ts embeds the result into the payload.
 */
export async function buildStaticSnapshot(opts: {
  storage: Storage
  scanId: string
  config: UnlighthouseConfig
  version?: string
  logger?: Logger
  /** Pre-run these packs into the cache before collecting (default: the dashboard set + registered custom packs). Pass [] to only collect already-cached runs. */
  packs?: readonly string[]
  /** Pack registry (built-ins + host-supplied custom packs) so custom packs pre-run into the snapshot. */
  packRegistry?: PackRegistry
}): Promise<StaticSnapshot> {
  const { storage, config } = opts
  const scanId = parseScanId(opts.scanId)
  const scan = await storage.scans.get(scanId)
  const { items: routes } = await storage.routes.listForScan(scanId, { pageSize: 10_000 })

  // Pre-run the dashboard packs so pack.run and pack.summaries hit the cache
  // offline. Runs in Node at build time where zlib/crypto are available;
  // failures are non-fatal (that pack page just shows empty offline).
  const defaultPacks = opts.packRegistry
    ? Array.from(new Set([
        ...STATIC_SNAPSHOT_PACKS,
        ...opts.packRegistry.list().map(p => p.name),
      ]))
    : STATIC_SNAPSHOT_PACKS
  const packs = opts.packs ?? defaultPacks
  if (packs.length) {
    const handlers = createHandlers()
    const ctx = createStaticHandlerCtx(storage, config, opts.version, opts.packRegistry)
    const scanDevices = Array.from(new Set<Device>([
      ...(scan?.summary?.devices ?? []),
      ...routes.map(r => r.device),
    ]))
    const perDeviceTargets = scanDevices.length > 1
      ? scanDevices
      : []

    for (const pack of packs) {
      try {
        await handlers['pack.run'].run({ scanId, pack }, ctx)
      }
      catch (err) {
        logOperationalWarn('host.static_snapshot_pack_failed', err, { scanId, pack }, opts.logger)
      }
      for (const device of perDeviceTargets) {
        try {
          await handlers['pack.run'].run({ scanId, pack, device }, ctx)
        }
        catch (err) {
          logOperationalWarn('host.static_snapshot_pack_failed', err, { scanId, pack, device }, opts.logger)
        }
      }
    }
  }

  const packRuns = await storage.packRuns.listForScan(scanId)

  // Contract blobs the read handlers reconcile route/summary/categories from,
  // plus any blob a pack-run cache row spilled to (large reports).
  const blobKeys = new Set<string>()
  for (const r of routes) {
    const key = routeContractBlobKey(r)
    if (key)
      blobKeys.add(key)
  }
  for (const run of packRuns) {
    const key = run.reportBlobKey
    if (key)
      blobKeys.add(key)
  }
  const blobs: Record<string, string> = {}
  for (const key of blobKeys) {
    const buf = await storage.blobs.get(key)
    if (buf)
      blobs[key] = new TextDecoder().decode(buf)
  }
  // Recover native modes before the offline snapshot loses access to raw LHRs.
  // This changes the export only. Historical storage remains untouched.
  for (const route of routes) {
    const key = routeContractBlobKey(route)
    const contract = key
      ? await loadRouteContract(storage.blobs, route)
      : null
    if (key && contract)
      blobs[key] = JSON.stringify(contract)
  }

  const allSites = await storage.sites.list()
  let sites: SiteRecord[]
  if (scan) {
    const scanOrigin = originOf(scan.site)
    const matchingSites = allSites.filter(site => originOf(site.url) === scanOrigin)
    sites = matchingSites.length > 0
      ? matchingSites
      : [
          {
            id: encodeURIComponent(scanOrigin),
            name: hostnameOf(scan.site),
            url: scan.site,
            group: null,
            createdAt: scan.startedAt,
          },
        ]
  }
  else {
    sites = []
  }

  return {
    scans: scan
      ? [scan]
      : [],
    routes,
    blobs,
    packRuns,
    sites,
    config,
    version: opts.version,
  }
}

const WRITE_COMMANDS = new Set<CommandName>([
  'scan.start',
  'scan.cancel',
  'scan.pause',
  'scan.resume',
  'scan.delete',
  'scan.import',
  'scan.rescanAll',
  'route.rescan',
  'history.rescan',
  'sites.create',
  'sites.delete',
])

const LIVE_ONLY_COMMANDS = new Set<CommandName>([
  ...WRITE_COMMANDS,
  'scan.preview',
])

function seedStorage(snapshot: StaticSnapshot): Storage {
  const storage = memoryStorage()

  // Blobs first — handlers reconcile route/summary from the contract blob.
  for (const [key, json] of Object.entries(snapshot.blobs))
    void storage.blobs.put(key, new TextEncoder().encode(json))

  for (const scan of snapshot.scans)
    void storage.scans.create(scan)

  // Group rows by (scanId, device) for putBatch; all artifact keys ride through
  // unchanged so an offline snapshot points at the blobs it actually contains.
  const byScanDevice = new Map<string, ScanRoute[]>()
  for (const r of snapshot.routes) {
    const k = `${r.scanId}::${r.device}`
    const list = byScanDevice.get(k) ?? []
    list.push(r)
    byScanDevice.set(k, list)
  }
  for (const [k, rows] of byScanDevice) {
    const [scanId, device] = k.split('::')
    if ((device === 'mobile' || device === 'desktop') && scanId)
      void storage.routes.putBatch(parseScanId(scanId), device, rows)
  }

  for (const run of snapshot.packRuns)
    void storage.packRuns.put(run)

  for (const site of snapshot.sites)
    void storage.sites.create(site)

  return storage
}

function createStaticHandlerCtx(
  storage: Storage,
  config: UnlighthouseConfig,
  version?: string,
  packs?: PackRegistry,
): HandlerCtx {
  const core: UnlighthouseCore = {
    run: () => {
      throw new Error(WRITE_REJECT_MESSAGE)
    },
    session: () => null,
    hooks: createHooks<HookMap>(),
  }
  const auditor: Auditor = {
    capabilities: {
      reliablePerfScores: false,
      reliableFieldData: false,
      supportsThrottling: false,
      categories: [
        'performance',
        'accessibility',
        'seo',
        'best-practices',
        'agentic-browsing',
      ],
    },
    audit: async () => {
      throw new Error(WRITE_REJECT_MESSAGE)
    },
  }
  return {
    core,
    auditor,
    storage,
    config,
    version: version ?? 'static',
    ...(packs
      ? { packs }
      : {}),
  }
}

function buildStaticPackRegistry(snapshot: StaticSnapshot, provided?: PackRegistry): PackRegistry | undefined {
  const extraPacks: Pack<unknown>[] = []
  const seen = new Set<string>()
  for (const run of snapshot.packRuns) {
    const baseName = run.packName.replace(/@(?:mobile|desktop)$/, '')
    if (!baseName || seen.has(baseName))
      continue
    if (provided?.get(baseName) || (!provided && getPack(baseName)))
      continue
    seen.add(baseName)
    extraPacks.push({
      name: baseName,
      description: `Custom pack (${baseName})`,
      version: run.packVersion,
      reportSchema: z.unknown(),
      reconciler: async () => {
        throw new Error(`${baseName}: report was not pre-computed in this static report`)
      },
      ui: { tab: baseName },
    })
  }
  if (extraPacks.length === 0)
    return provided
  const basePacks = provided?.list() ?? []
  return createPackRegistry([
    ...basePacks,
    ...extraPacks,
  ])
}

/**
 * Build an `UnlighthouseClient` that answers from `snapshot` instead of HTTP.
 * Drop-in for the live client — same method shape — so the UI's `useApi()`
 * doesn't change.
 */
export function createStaticClient(
  snapshot: StaticSnapshot,
  opts?: { packs?: PackRegistry },
): UnlighthouseClient {
  const storage = seedStorage(snapshot)
  const handlers = createHandlers()
  const executor = createCommandExecutor({ handlers })
  const packRegistry = buildStaticPackRegistry(snapshot, opts?.packs)
  const ctx = createStaticHandlerCtx(storage, snapshot.config, snapshot.version, packRegistry)

  const client = {} as Record<string, unknown>
  for (const [name, cmd] of commandEntries()) {
    const handler = handlers[name]

    if (cmd.streaming) {
      // Streaming reads (events.*) are live-only; offline yields nothing.
      client[name] = () => (async function* () {})()
      continue
    }

    client[name] = async (input: unknown) => {
      if (LIVE_ONLY_COMMANDS.has(name))
        throw new Error(WRITE_REJECT_MESSAGE)
      if (!handler || typeof handler.run !== 'function')
        throw new Error(`${name}: not available in a static report`)
      const output = await executor.execute(name, input ?? {}, ctx)
      return cmd.output.parse(output)
    }
  }
  return client as UnlighthouseClient
}
