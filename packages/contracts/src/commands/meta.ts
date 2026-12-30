// meta commands — self-describing surface, health, auditor introspection.
// `manifest` is the load-bearing AI-integration command (v1.md lines 864–880).
// `auditors.list` is CLI-hidden; its info also surfaces via `manifest` output.

import { z } from 'zod'
import { defineCommand } from './define'

// ── manifest ────────────────────────────────────────────────────────────────
export const Manifest = defineCommand({
  name: 'manifest',
  effect: 'read',
  description: 'Self-describing surface: every command, hook, error code, and default config.',
  input: z.object({}),
  output: z.object({
    name: z.literal('unlighthouse'),
    version: z.string(),
    /**
     * Base URL the published JSON Schema files (D-037) are served from, e.g.
     * `https://unlighthouse.dev/schema/v1`. Kept in lockstep with the CLI's
     * `SCHEMA_BASE_URL` and the contracts `emit-schemas` script.
     */
    schemaBaseUrl: z.string(),
    commands: z.array(
      z.object({
        name: z.string(),
        description: z.string(),
        streaming: z.boolean(),
        inputSchema: z.unknown(), // JSON Schema, from z.toJSONSchema()
        outputSchema: z.unknown(),
        /** Published input JSON Schema URL: `<schemaBaseUrl>/<name>.input.json`. */
        inputSchemaUrl: z.string(),
        /** Published output JSON Schema URL: `<schemaBaseUrl>/<name>.output.json`. */
        outputSchemaUrl: z.string(),
        exitCodes: z.record(z.string(), z.number()).optional(),
      }),
    ),
    /**
     * Raw-binary dashboard endpoints (screenshots, route detail, raw LHR, scan
     * export) that live outside the typed command surface. Self-described here
     * so the escape hatch is discoverable rather than folklore (D-037 / D-005).
     */
    binaryEndpoints: z.array(
      z.object({
        method: z.string(),
        path: z.string(),
        description: z.string(),
        binary: z.literal(true),
      }),
    ),
    hooks: z.array(
      z.object({
        name: z.string(),
        payloadSchema: z.unknown(),
      }),
    ),
    errors: z.array(
      z.object({
        code: z.string(),
        description: z.string(),
      }),
    ),
    errorEnvelopeSchema: z.unknown(),
    /** Full default config tree (literal `defaultConfig` const from contracts). */
    defaults: z.unknown(),
    /** Auditors known to the host preset; surfaces in lieu of `auditors.list`. */
    auditors: z.array(
      z.object({
        name: z.string(),
        capabilities: z.record(z.string(), z.unknown()),
      }),
    ),
  }),
})

// ── health ──────────────────────────────────────────────────────────────────
export const Health = defineCommand({
  name: 'health',
  effect: 'read',
  description: 'Check server health and storage reachability.',
  input: z.object({}),
  output: z.object({
    ok: z.boolean(),
    version: z.string(),
    uptimeMs: z.number().nonnegative(),
    storage: z.object({
      rows: z.enum(['ok', 'degraded', 'down']),
      blobs: z.enum(['ok', 'degraded', 'down']),
    }),
    activeScans: z.number().int().nonnegative(),
    root: z.string().optional(),
    site: z.string().optional(),
  }),
})

export const Ready = defineCommand({
  name: 'ready',
  effect: 'read',
  description: 'Check server readiness for deploy probes.',
  input: z.object({}),
  output: Health.output,
})

// ── auditors.list ───────────────────────────────────────────────────────────
// Hidden in CLI per v1.md line 14 — info also surfaces in `manifest`.
export const AuditorsList = defineCommand({
  name: 'auditors.list',
  effect: 'read',
  description: 'List registered auditors and their capabilities.',
  input: z.object({}),
  output: z.object({
    auditors: z.array(
      z.object({
        name: z.string(),
        capabilities: z.record(z.string(), z.unknown()),
      }),
    ),
  }),
  cli: { hidden: true },
})
