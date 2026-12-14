// Testable Node-side HTTP module for the Lighthouse audit container.
//
// The executable process/env/listen lifecycle lives in `entry.ts`. Keeping it
// out of this module makes the published `./server` subpath safe to import and
// lets tests exercise the HTTP interface without opening a real socket.

import type { Logger } from '@unlighthouse/contracts'
import type { Auditor, AuditorReport, LighthouseAuditRequest } from '@unlighthouse/contracts/ports'
import { Buffer } from 'node:buffer'
import { timingSafeEqual } from 'node:crypto'
import { logOperationalError } from '@unlighthouse/contracts/logging'
import { parseLighthouseAuditRequest } from '@unlighthouse/contracts/ports'
import {
  assertBodySize,
  defineEventHandler,
  getHeader,
  H3,
  isError,
  readBody,
} from 'h3'

const MAX_AUDIT_BODY_BYTES = 64 * 1024
const MAX_OPTION_DEPTH = 10

const FORBIDDEN_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

const ALLOWED_LIGHTHOUSE_CONFIG_KEYS = new Set(['extends', 'settings'])

const ALLOWED_LIGHTHOUSE_FLAG_KEYS = new Set([
  'onlyCategories',
  'onlyAudits',
  'skipAudits',
  'locale',
  'throttlingMethod',
  'throttling',
  'formFactor',
  'screenEmulation',
  'emulatedUserAgent',
  'disableStorageReset',
  'disableFullPageScreenshot',
  'maxWaitForFcp',
  'maxWaitForLoad',
  'pauseAfterFcpMs',
  'pauseAfterLoadMs',
  'networkQuietThresholdMs',
  'cpuQuietThresholdMs',
  'blockedUrlPatterns',
  'clearStorageTypes',
  'ignoreStatusCode',
  'skipAboutBlank',
  'budgets',
])

export interface CreateLighthouseContainerServerOptions {
  /** Bearer token shared with the Worker-side container auditor. */
  token: string
  /** Whether the entry resolved every environment value required by the auditor. */
  auditorConfigured: boolean
  /** Lazily resolves the real Lighthouse auditor on the first audit request. */
  getAuditor: () => Promise<Auditor>
  /** Node version reported by the health endpoint. */
  nodeVersion: string
  /** Operational logger; defaults to the process console. */
  logger?: Pick<Logger, 'warn' | 'error'>
}

function constantTimeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a)
  const bb = Buffer.from(b)
  if (ab.byteLength !== bb.byteLength)
    return false
  return timingSafeEqual(ab, bb)
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function assertNoForbiddenKeys(value: unknown, depth = 0): void {
  if (depth > MAX_OPTION_DEPTH)
    throw new TypeError('Lighthouse audit options exceed maximum nesting depth.')
  if (Array.isArray(value)) {
    for (const item of value)
      assertNoForbiddenKeys(item, depth + 1)
    return
  }
  if (!isPlainRecord(value))
    return
  for (const key of Object.getOwnPropertyNames(value)) {
    if (FORBIDDEN_OBJECT_KEYS.has(key))
      throw new TypeError(`Disallowed Lighthouse option key: ${key}`)
    assertNoForbiddenKeys(value[key], depth + 1)
  }
}

function sanitizeAllowlistedRecord(
  input: Record<string, unknown>,
  allowedKeys: ReadonlySet<string>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const key of Object.getOwnPropertyNames(input)) {
    if (FORBIDDEN_OBJECT_KEYS.has(key) || !allowedKeys.has(key))
      throw new TypeError(`Disallowed Lighthouse option key: ${key}`)
    const value = input[key]
    assertNoForbiddenKeys(value)
    out[key] = value
  }
  return out
}

function sanitizeLighthouseFlags(flags: Record<string, unknown> | undefined): Record<string, unknown> | undefined {
  if (flags === undefined)
    return undefined
  return sanitizeAllowlistedRecord(flags, ALLOWED_LIGHTHOUSE_FLAG_KEYS)
}

function sanitizeLighthouseConfig(config: Record<string, unknown> | undefined): Record<string, unknown> | undefined {
  if (config === undefined)
    return undefined
  const out: Record<string, unknown> = {}
  for (const key of Object.getOwnPropertyNames(config)) {
    if (FORBIDDEN_OBJECT_KEYS.has(key) || !ALLOWED_LIGHTHOUSE_CONFIG_KEYS.has(key))
      throw new TypeError(`Disallowed Lighthouse config key: ${key}`)
    if (key === 'extends') {
      if (config.extends !== 'lighthouse:default')
        throw new TypeError('Lighthouse config extends must be "lighthouse:default".')
      out.extends = 'lighthouse:default'
    }
    else if (key === 'settings') {
      if (!isPlainRecord(config.settings))
        throw new TypeError('Lighthouse config settings must be an object.')
      out.settings = sanitizeAllowlistedRecord(config.settings, ALLOWED_LIGHTHOUSE_FLAG_KEYS)
    }
  }
  return out
}

function isAllowedAuditUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  }
  catch {
    return false
  }
}

function parseValidatedAuditRequest(rawBody: unknown): LighthouseAuditRequest {
  const parsed = parseLighthouseAuditRequest(rawBody)
  if (!isAllowedAuditUrl(parsed.url))
    throw new TypeError('Audit URL must use the http or https scheme.')
  return {
    url: parsed.url,
    device: parsed.device,
    config: sanitizeLighthouseConfig(parsed.config),
    flags: sanitizeLighthouseFlags(parsed.flags),
  }
}

function stripReportEnrichments(report: AuditorReport): Omit<AuditorReport, 'extracted' | 'lhrGzip' | 'auditor'> {
  const { extracted: _extracted, lhrGzip: _lhrGzip, auditor: _auditor, ...rawLhr } = report
  return rawLhr
}

export function createLighthouseContainerServer(opts: CreateLighthouseContainerServerOptions): H3 {
  if (opts.auditorConfigured && (typeof opts.token !== 'string' || opts.token.trim().length === 0))
    throw new Error('Lighthouse container server requires a non-empty auth token when auditorConfigured is true.')

  const logger = opts.logger ?? console
  const app = new H3()

  app.get(
    '/health',
    defineEventHandler(() => ({
      ok: true,
      service: 'unlighthouse-lighthouse',
      node: opts.nodeVersion,
    })),
  )

  app.post(
    '/audit',
    defineEventHandler(async (event) => {
      if (!opts.auditorConfigured) {
        event.res.status = 503
        return { error: 'auditor_not_configured', detail: 'Container is missing required env vars' }
      }

      const auth = getHeader(event, 'authorization') ?? ''
      if (!constantTimeEqual(auth, `Bearer ${opts.token}`)) {
        event.res.status = 401
        return { error: 'unauthorized' }
      }

      let body: LighthouseAuditRequest
      try {
        assertBodySize(event, MAX_AUDIT_BODY_BYTES)
        const rawBody: unknown = await readBody(event)
        body = parseValidatedAuditRequest(rawBody)
      }
      catch (err) {
        if (isError(err) && err.status === 413) {
          event.res.status = 413
          return { error: 'payload_too_large' }
        }
        event.res.status = 400
        return { error: 'invalid audit request' }
      }

      try {
        const auditor = await opts.getAuditor()
        const report = await auditor.audit(body.url, undefined, {
          device: body.device,
          lighthouseConfig: body.config,
          lighthouseFlags: body.flags,
        })
        return stripReportEnrichments(report)
      }
      catch (err) {
        event.res.status = 502
        logOperationalError('lighthouse_container.audit_failed', err, { url: body.url }, logger)
        return {
          error: 'audit_failed',
          detail: err instanceof Error
            ? err.message
            : String(err),
        }
      }
    }),
  )

  return app
}
