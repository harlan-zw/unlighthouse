// query.* commands — read-only access to Storage for agent / dashboard use.
// `query.metrics` was folded into `query.routes` via a `projection` option.
// See v1.md §"Catalogue" line 805 + 809.

import { z } from 'zod'
import {
  CategorySchema,
  DeviceSchema,
  MetricNameSchema,
  PaginatedSchema,
  ScanIdSchema,
  ScanRouteSchema,
  UrlSchema,
} from '../types/atoms'
import { defineCommand } from './define'

// ── query.routes ────────────────────────────────────────────────────────────
export const QueryRoutes = defineCommand({
  name: 'query.routes',
  effect: 'read',
  description:
    'Query route rows across scans. Pass scanId to scope to one scan, or projection to return selected metrics.',
  input: z.object({
    scanId: ScanIdSchema.optional(),
    site: UrlSchema.optional(),
    device: DeviceSchema.optional(),
    branch: z.string().optional(),
    urlPattern: z.string().optional(),
    /** Limit columns returned. Empty / undefined returns the full row. */
    projection: z.array(MetricNameSchema).optional(),
    filter: z
      .object({
        minScore: z.partialRecord(CategorySchema, z.number()).optional(),
        maxMetric: z.partialRecord(MetricNameSchema, z.number()).optional(),
      })
      .optional(),
    sort: z
      .enum([
        'score-asc',
        'score-desc',
        'lcp-asc',
        'lcp-desc',
        'url-asc',
        'capturedAt-desc',
      ])
      .optional(),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(500).default(50),
  }),
  /**
   * When `projection` is set, only the named metric columns are populated;
   *  callers should treat the un-projected fields as `null`.
   */
  output: PaginatedSchema(ScanRouteSchema),
})

// ── query.sql ───────────────────────────────────────────────────────────────
const SqlEngineSchema = z.enum(['sqlite', 'libsql', 'd1'])

export const QuerySql = defineCommand({
  name: 'query.sql',
  effect: 'read',
  description:
    'Run a read-only SQLite query (SELECT or WITH) across all Unlighthouse tables (sites, scans, scan_routes, pack_runs, comparisons, comparison_diffs, assertions, scan_crux), or set schema: true to inspect table schemas and row counts.',
  http: { method: 'POST' },
  input: z.object({
    sql: z.string().trim().min(1).max(16_384).optional().describe('Read-only SQLite SELECT or WITH query. Omit when schema is true.'),
    schema: z.boolean().optional().describe('Return table names, column types, grain descriptions, and row counts instead of running a query.'),
    limit: z.coerce.number().int().min(1).max(1000).default(100).optional().describe('Maximum rows to return (1-1000, default 100).'),
  }),
  output: z.union([
    z.object({
      mode: z.literal('query'),
      columns: z.array(z.object({
        name: z.string(),
        type: z.string(),
      })),
      rows: z.array(z.record(z.string(), z.unknown())),
      meta: z.object({
        rowCount: z.number().int().nonnegative(),
        truncated: z.boolean(),
        queryMs: z.number().nonnegative(),
        engine: SqlEngineSchema,
      }),
    }),
    z.object({
      mode: z.literal('schema'),
      engine: SqlEngineSchema,
      tables: z.array(z.object({
        name: z.string(),
        grain: z.string(),
        rowCount: z.number().int().nonnegative().nullable(),
        columns: z.array(z.object({
          name: z.string(),
          type: z.string(),
          nullable: z.boolean(),
          primaryKey: z.boolean(),
        })),
      })),
      notes: z.array(z.string()),
    }),
  ]),
  exitCodes: { INPUT_INVALID: 2, NOT_SUPPORTED: 1 },
})
