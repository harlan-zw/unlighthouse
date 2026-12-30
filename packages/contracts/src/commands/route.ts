// route.* commands — operations against a single route within a scan.

import { z } from 'zod'
import {
  AuditFindingSchema,
  CategorySchema,
  DeviceSchema,
  EntitySchema,
  ExtractedMetricsSchema,
  ReconciledReportSchema,
  ScanIdSchema,
  ScanRouteSchema,
  StackPackSchema,
  UrlSchema,
} from '../types/atoms'
import { defineCommand } from './define'

// ── route.get ──────────────────────────────────────────────────────────────
export const RouteGet = defineCommand({
  name: 'route.get',
  effect: 'read',
  description: 'Get route metrics, category scores, audit findings, screenshot URL, and Lighthouse provenance for one URL.',
  input: z.object({
    scanId: ScanIdSchema,
    url: UrlSchema,
    device: DeviceSchema.optional(),
  }),
  output: z.object({
    route: ScanRouteSchema,
    // Categories carry both a pre-aggregated summary (counts) AND the
    // raw auditRefs so consumers can render per-category breakdowns
    // (failing list, passing list) without a second API call. Weights
    // come from the LHR auditRefs so a "what dropped the score most"
    // sort works.
    categories: z.array(z.object({
      id: z.string(),
      title: z.string(),
      score: z.number().nullable(),
      categoryScoreDisplayMode: z.enum(['gauge', 'fraction']).nullable(),
      auditCount: z.number().int(),
      passingCount: z.number().int(),
      failingCount: z.number().int(),
      auditRefs: z.array(z.object({
        id: z.string(),
        weight: z.number(),
        group: z.string().nullish(),
      })),
    })),
    audits: z.record(z.string(), AuditFindingSchema),
    provenance: ReconciledReportSchema.shape.provenance,
    stackPacks: z.array(StackPackSchema).nullable(),
    entities: z.array(EntitySchema).nullable(),
    screenshotUrl: z.string().nullable(),
    // Devices this URL was audited on within the scan — so the UI can
    // show a device toggle without a second probe call. Mirrors the
    // legacy /dashboard/route response shape that route.get replaces.
    availableDevices: z.array(DeviceSchema),
  }),
  exitCodes: { ROUTE_NOT_FOUND: 66, SCAN_NOT_FOUND: 64 },
})

// ── route.audits ───────────────────────────────────────────────────────────
export const RouteAudits = defineCommand({
  name: 'route.audits',
  effect: 'read',
  description: 'Get audit findings and detail items for one route, optionally filtered by category.',
  input: z.object({
    scanId: ScanIdSchema,
    url: UrlSchema,
    device: DeviceSchema.optional(),
    category: CategorySchema.optional(),
  }),
  output: z.object({
    audits: z.array(z.object({
      id: z.string(),
      title: z.string().nullable(),
      description: z.string().nullable(),
      score: z.number().nullable(),
      severity: z.enum(['pass', 'warn', 'fail']).nullable(),
      scoreDisplayMode: z.string(),
      errorMessage: z.string().nullable(),
      displayValue: z.string().nullable(),
      weight: z.number(),
      metricSavings: z.object({
        LCP: z.number().optional(),
        FCP: z.number().optional(),
        INP: z.number().optional(),
        CLS: z.number().optional(),
        TBT: z.number().optional(),
      }).nullable(),
      items: z.array(z.unknown()).nullable(),
    })),
  }),
  exitCodes: { ROUTE_NOT_FOUND: 66, SCAN_NOT_FOUND: 64 },
})

// ── route.rescan ────────────────────────────────────────────────────────────
export const RouteRescan = defineCommand({
  name: 'route.rescan',
  effect: 'scan',
  description: 'Re-audit one URL in an existing scan. Optionally override the auditor or riplh layer.',
  input: z.object({
    scanId: ScanIdSchema,
    url: UrlSchema,
    device: DeviceSchema.optional(),
    auditor: z.enum(['riplh', 'local']).optional().describe('Audit backend override for this route: "local" (Chrome Lighthouse) or "riplh".'),
    layer: z.enum([
      'auto',
      'static',
      'escalate',
      'browser',
    ]).optional().describe('riplh execution layer override: "auto", "static", "escalate", or "browser".'),
  }),
  output: z.object({
    scanId: ScanIdSchema,
    url: UrlSchema,
    metrics: ExtractedMetricsSchema,
  }),
  exitCodes: { ROUTE_NOT_FOUND: 66, SCAN_NOT_FOUND: 64 },
})
