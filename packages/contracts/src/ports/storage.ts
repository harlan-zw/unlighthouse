import type { PackRun } from '../packs'
import type {
  Device,
  DeviceMatrix,
  ExtractedMetrics,
  Paginated,
  Scan,
  ScanId,
  ScanRoute,
  ScanStatus,
  ScanSummary,
} from '../types/atoms'

export type {
  Device,
  DeviceMatrix,
  ExtractedMetrics,
  PackRun,
  Paginated,
  Scan,
  ScanId,
  ScanRoute,
  ScanStatus,
  ScanSummary,
}

declare const storedSiteId: unique symbol

/**
 * The id of a Site row that this Storage holds. Only a `SiteRepository` returns
 * one, so a site id from another host or from a payload does not fit.
 */
export type StoredSiteId = string & { readonly [storedSiteId]: true }

// Insert shape: persisted Scan minus server-managed fields.
// @TODO: tighten to a Zod-inferred ScanInsert once contracts/types adds it.
export type ScanInsert = Omit<Scan, 'siteId' | 'completedAt' | 'summary'> & {
  siteId?: StoredSiteId | null
  completedAt?: Scan['completedAt']
  summary?: Scan['summary']
}

export interface ListQuery {
  page?: number
  pageSize?: number
  site?: string
  device?: Device
  branch?: string
  status?: ScanStatus
  [k: string]: unknown
}

/**
 * Sort modes pushed to the storage adapter. Storage implementations that
 * understand them issue a real `ORDER BY` clause; ones that don't fall back
 * to the application-side sort the API handler does on the page slice.
 *
 * The set mirrors the wire format on `scan.results.input.sort` /
 * `query.routes.input.sort` 1:1 — kept in sync by convention.
 */
export type RouteSort
  = | 'score-asc'
    | 'score-desc'
    | 'lcp-asc'
    | 'lcp-desc'
    | 'cls-asc'
    | 'cls-desc'
    | 'fcp-asc'
    | 'fcp-desc'
    | 'tbt-asc'
    | 'tbt-desc'
    | 'ttfb-asc'
    | 'ttfb-desc'
    | 'si-asc'
    | 'si-desc'
    | 'inp-asc'
    | 'inp-desc'
    | 'url-asc'
    | 'capturedAt-desc'

/**
 * Filters that storage adapters can push down to SQL. The application-side
 * fallback in api/handlers/scan.ts honours the same shape so behaviour stays
 * identical whether or not the adapter implements push-down.
 */
export interface RouteFilter {
  /**
   * Lighthouse category id → minimum score (0..1). A row matches when every
   * listed category column is ≥ the threshold (null columns excluded).
   */
  minScore?: Partial<Record<'performance' | 'accessibility' | 'seo' | 'best-practices' | 'agentic-browsing', number>>
  /**
   * Metric column id → maximum value. A row matches when every listed metric
   * is ≤ the threshold (null columns ignored — "no data" is not "too high").
   */
  maxMetric?: Partial<Record<'lcp' | 'cls' | 'inp' | 'fcp' | 'ttfb' | 'tbt' | 'si', number>>
  /**
   * URL substring (case-sensitive). SQL adapters use `url LIKE '%pattern%'`;
   * the wire field on `scan.results` allows a regex source — push-down
   * matches the literal substring fast path, falls back to the API handler's
   * RegExp for anything fancier.
   */
  urlPattern?: string
}

export interface RouteListQuery {
  page?: number
  pageSize?: number
  // D-029: optional device filter. Omitted = aggregate across the matrix
  // (every row, every device). `pack.run` / `scan.results` callers that want
  // a specific device pass it here; the wire on those commands carries the
  // same optional field.
  device?: Device
  /**
   * Storage-side filter push-down (see RouteFilter). Adapters that can't
   * push-down ignore this and let the API handler filter the page slice
   * in JS — behaviour is identical, perf differs at 10k+ rows.
   */
  filter?: RouteFilter
  /**
   * Storage-side sort. Same fallback semantics as `filter`.
   */
  sort?: RouteSort
  [k: string]: unknown
}

export interface FindPreviousQuery {
  site: string
  device: Device
  branch?: string
  excludeScanId?: string
  beforeStartedAt?: string
  allowCrossBranch?: boolean
}

export interface ScanRepository {
  create: (scan: ScanInsert) => Promise<Scan>
  get: (scanId: ScanId) => Promise<Scan | null>
  update: (scanId: ScanId, patch: Partial<ScanInsert>) => Promise<Scan>
  findPrevious: (q: FindPreviousQuery) => Promise<Scan | null>
  list: (q: ListQuery) => Promise<Paginated<Scan>>
  delete: (scanId: ScanId) => Promise<void>
}

/**
 * Route metrics plus the exact artifact keys written by the ingest module.
 * Adapters derive deterministic LHR/report defaults for callers that only have
 * metrics (for example imports), while ingest passes the concrete keys so row
 * pointers cannot drift from blob writes.
 */
export type ScanRouteWrite = ExtractedMetrics & Partial<Pick<ScanRoute, 'lhrBlobKey' | 'reportBlobKey' | 'screenshotBlobKey'>>

export interface ScanRouteRepository {
  /**
   * Hot path; must be transactional.
   * D-029: `device` is part of the row identity. Single-device callers pass
   * the scan's only device; matrix callers fan out per-device. Default of
   * 'mobile' keeps signatures non-breaking for legacy single-device flows.
   */
  putBatch: (scanId: ScanId, device: Device, rows: ScanRouteWrite[]) => Promise<void>
  /** route.rescan path. */
  upsert: (scanId: ScanId, device: Device, row: ScanRouteWrite) => Promise<void>
  listForScan: (scanId: ScanId, q?: RouteListQuery) => Promise<Paginated<ScanRoute>>
  /** Indexed dashboard lookup. Returns every device row for one route path. */
  findByPath: (scanId: ScanId, path: string) => Promise<ScanRoute[]>
  /** Returns one row. Device is required: rows are PK'd on (scanId, url, device). */
  get: (scanId: ScanId, url: string, device: Device) => Promise<ScanRoute | null>
  /** Selective delete. Omit `url` to drop every row for the scan. Omit `device` (but provide url) to drop every device row for that URL. */
  delete: (scanId: ScanId, url?: string, device?: Device) => Promise<void>
}

export interface BlobPutOptions {
  ttl?: number
  contentType?: string
}

export interface BlobStore {
  put: (key: string, data: Uint8Array, opts?: BlobPutOptions) => Promise<void>
  get: (key: string) => Promise<Uint8Array | null>
  /**
   * Optional zero-copy read for HTTP downloads. Parsers continue to use
   * `get`; hosts with native streaming bodies (R2, filesystem) expose this so
   * large artifacts are not buffered in Worker memory.
   */
  getStream?: (key: string) => Promise<ReadableStream<Uint8Array> | null>
  has: (key: string) => Promise<boolean>
  delete: (key: string) => Promise<void>
  /**
   * List every key under `prefix` (D-044). Backends map this to their native
   * prefix listing (unstorage `getKeys`, R2 `list({ prefix })`). Retention
   * pruning uses it to enumerate a scan's namespaced blobs (`scans/<id>/**`)
   * rather than re-deriving keys, so it stays correct as the key layout evolves.
   */
  list: (prefix: string) => Promise<string[]>
}

// ============================================================================
// Report-side repositories (dashboard-private aggregations).
//
// These domain records deliberately mirror the persisted columns without
// importing Drizzle. SQL adapters remain structurally compatible while every
// storage consumer retains the owned contract.
// ============================================================================

export interface ReportListRepository<Row> {
  list: (scanId: ScanId) => Promise<Row[]>
}

export interface ScanCruxRecord {
  id: number
  scanId: string
  hostname: string
  formFactor: 'PHONE' | 'DESKTOP'
  seriesJson: string
  fetchedAt: Date
}

// v2: dashboard aggregation tables removed. Only CrUX (external field data)
// remains. All cross-route analysis flows through the pack system.
export interface ReportRepositories {
  crux: ReportListRepository<ScanCruxRecord>
}

export interface ComparisonListQuery {
  site?: string
  baseScanId?: ScanId
  currentScanId?: ScanId
}

export interface ComparisonRecord {
  id: number
  baseScanId: string | null
  currentScanId: string | null
  improved: number
  regressed: number
  unchanged: number
  newUrls: number
  removedUrls: number
  createdAt: Date | null
}

export interface ComparisonDiffRecord {
  id: number
  comparisonId: number | null
  path: string
  url: string
  device: Device
  metricDiffs: string
  severity: string
}

export interface ComparisonRepository {
  /** Lists comparison header rows. Diffs are fetched separately. */
  list: (q: ComparisonListQuery) => Promise<ComparisonRecord[]>
  get: (id: number) => Promise<ComparisonRecord | null>
  /** Latest comparison whose `currentScanId === scanId`, with diffs joined. */
  latestForCurrent: (scanId: ScanId) => Promise<(ComparisonRecord & { diffs: ComparisonDiffRecord[] }) | null>
  diffs: (comparisonId: number) => Promise<ComparisonDiffRecord[]>
}

// Pack run cache (D-028). Scans are immutable, so (scanId, packName, packVersion)
// uniquely identifies a reconciliation output — once written, it never changes.
// Bumping the pack version invalidates the cache implicitly.
export interface PackRunRepository {
  get: (scanId: ScanId, packName: string, packVersion: string) => Promise<PackRun | null>
  put: (run: PackRun) => Promise<void>
  listForScan: (scanId: ScanId) => Promise<PackRun[]>
  delete: (scanId: ScanId, packName?: string) => Promise<void>
}

export interface SiteRecord {
  id: StoredSiteId
  name: string
  url: string
  group: string | null
  createdAt: string
}

export type SiteInsert = Omit<SiteRecord, 'id'> & { id: string }

export interface SiteRepository {
  list: () => Promise<SiteRecord[]>
  get: (id: string) => Promise<SiteRecord | null>
  getByUrl: (url: string) => Promise<SiteRecord | null>
  create: (site: SiteInsert) => Promise<SiteRecord>
  /** Return the Site with this id. Create it when the host does not have it. Safe to call from two writers at once. */
  ensure: (site: SiteInsert) => Promise<SiteRecord>
  update: (id: string, patch: Partial<Omit<SiteRecord, 'id'>>) => Promise<SiteRecord | null>
  delete: (id: string) => Promise<boolean>
}

export interface SqlColumnInfo {
  name: string
  type: string
}

export interface SqlQueryResult {
  columns: SqlColumnInfo[]
  rows: Record<string, unknown>[]
  rowCount: number
  truncated: boolean
  queryMs: number
  engine: 'sqlite' | 'libsql' | 'd1'
}

export interface SqlTableColumnInfo {
  name: string
  type: string
  nullable: boolean
  primaryKey: boolean
}

export interface SqlTableInfo {
  name: string
  grain: string
  rowCount: number | null
  columns: SqlTableColumnInfo[]
}

export interface SqlExecutor {
  engine: 'sqlite' | 'libsql' | 'd1'
  query: (sql: string, opts: { limit: number }) => Promise<SqlQueryResult>
  schema: () => Promise<SqlTableInfo[]>
}

export interface Storage {
  sites: SiteRepository
  scans: ScanRepository
  routes: ScanRouteRepository
  blobs: BlobStore
  reports: ReportRepositories
  comparisons: ComparisonRepository
  packRuns: PackRunRepository
  /**
   * Optional read-only SQL executor for `query.sql` (CLI/MCP/HTTP).
   * SQLite and libSQL hosts provide this; memory storage omits it.
   */
  sql?: SqlExecutor
  /**
   * Optional raw adapter handle for legacy SQL-only flows such as assertions
   * and comparison reports. Consumers must narrow this before use.
   */
  db?: unknown
}
