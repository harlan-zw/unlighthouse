// history.* commands — cross-scan list / delete / rescan operations.

import { z } from 'zod'
import {
  DeviceSchema,
  PaginatedSchema,
  ScanIdSchema,
  ScanSchema,
  UrlSchema,
} from '../types/atoms'
import { defineCommand } from './define'

// ── history.list ────────────────────────────────────────────────────────────
export const HistoryList = defineCommand({
  name: 'history.list',
  effect: 'read',
  description: 'List past scans, optionally filtered by site, device, or branch.',
  input: z.object({
    site: UrlSchema.optional(),
    device: DeviceSchema.optional(),
    branch: z.string().optional(),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(500).default(50),
  }),
  output: PaginatedSchema(ScanSchema),
})

// ── history.rescan ──────────────────────────────────────────────────────────
export const HistoryRescan = defineCommand({
  name: 'history.rescan',
  effect: 'scan',
  description: 'Start a new scan using a previous scan\'s configuration.',
  input: z.object({
    scanId: ScanIdSchema,
    overrideSite: UrlSchema.optional(),
  }),
  output: z.object({
    scanId: ScanIdSchema,
    site: UrlSchema,
    startedAt: z.iso.datetime(),
    /** The scan whose config was cloned. */
    sourceScanId: ScanIdSchema,
  }),
  exitCodes: { SCAN_NOT_FOUND: 64, ACTIVE_SCAN_CONFLICT: 9 },
  // Agent can call scan.start with explicit config if a fresh scan is needed;
  // "rescan from history" is a UI convenience that conflicts with active scans.
  mcp: { hidden: true },
})

// ── history.prune ─────────────────────────────────────────────────────────
// D-044: enforce retention on demand. Agents / CI invoke it; the CLI host also
// runs it automatically after every scan when `retention` is configured. Reads
// `ctx.config.retention` merged with the (optional) per-call overrides below.
//
// A call without `confirm` is a preview. Deleting needs the text that the
// preview returned, which names the exact scans, so no single call can delete.
const PruneReasonSchema = z.enum(['count', 'age'])

const PruneScanDeletionSchema = z.object({
  scanId: ScanIdSchema,
  site: UrlSchema,
  startedAt: z.iso.datetime(),
  reasons: z.array(PruneReasonSchema),
  blobKeys: z.array(z.string()),
})

const PruneSiteResultSchema = z.object({
  site: UrlSchema,
  considered: z.number().int().nonnegative(),
  deleted: z.number().int().nonnegative(),
  protectedBaselines: z.number().int().nonnegative(),
  scanIds: z.array(ScanIdSchema),
})

export const HistoryPrune = defineCommand({
  name: 'history.prune',
  effect: 'destroy',
  description: 'Delete old scans per retention policy (oldest first, per site). The first call is a preview that deletes nothing. To delete the listed scans, call again with the same policy and the confirm text from the preview.',
  input: z.object({
    confirm: z.string().optional().describe('The confirm text from a preview. Omit it to preview.'),
    /** Override `config.retention.maxScansPerSite` for this call. */
    maxScansPerSite: z.coerce.number().int().positive().optional(),
    /** Override `config.retention.maxAgeDays` for this call. */
    maxAgeDays: z.coerce.number().int().positive().optional(),
    /** Override `config.retention.keepCiBaselines` for this call. */
    keepCiBaselines: z.boolean().optional(),
  }),
  output: z.object({
    /** True for a preview. The totals below then count what a confirmed call deletes. */
    dryRun: z.boolean(),
    /** Send this back to delete the listed scans. Null when no scan is left to delete. */
    confirm: z.string().nullable(),
    totalScansDeleted: z.number().int().nonnegative(),
    totalBlobsDeleted: z.number().int().nonnegative(),
    deletions: z.array(PruneScanDeletionSchema),
    perSite: z.array(PruneSiteResultSchema),
  }),
})
