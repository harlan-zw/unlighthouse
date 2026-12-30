// D-033: project the command registry onto a citty subcommand tree — the third
// transport alongside HTTP (core/api/http.ts) and MCP (mcp/projection.ts). Dot
// names map to nested subcommands (`scan.start` -> `unlighthouse scan start`);
// flags derive from each command's Zod input via `cittyFlagsFor`. A parity test
// (packages/unlighthouse/test/cli-parity.test.ts) asserts every non-hidden command projects with the
// flags this module derives, so the CLI can't drift from the registry.

import type { Command, CommandName } from '@unlighthouse/contracts/commands'
import type { HandlerCtx, HandlerMap } from '@unlighthouse/core/api/handlers'
import type { ArgsDef, CommandDef } from 'citty'
import { commandEntries, isAsyncIterable } from '@unlighthouse/contracts/commands'
import { ErrorCodes, UnlighthouseError } from '@unlighthouse/contracts/errors'
import { z } from 'zod'
import { readFlags } from './command-line'

const WRAPPER_TYPES = new Set([
  'optional',
  'nullable',
  'default',
  'nullish',
  'readonly',
  'catch',
  'pipe',
])
const OPTIONAL_WRAPPERS = new Set([
  'optional',
  'nullish',
  'default',
  'catch',
])
const JSON_ARRAY_ELEMENT_TYPES = new Set([
  'object',
  'record',
  'union',
  'discriminatedUnion',
  'array',
])
const TERMINAL_SCAN_STATUSES = new Set(['complete', 'error', 'cancelled'])

/** Flags that every projected subcommand reads, before or after its name. */
export const SHARED_CONTEXT_FLAGS: ArgsDef = {
  site: { type: 'string', description: 'Target site URL (overrides config).' },
  root: { type: 'string', description: 'Working directory for reading config and scan storage.' },
  auditor: { type: 'string', description: 'Audit backend: riplh (default), local (Chrome Lighthouse), psi, crux, or mock.' },
  layer: { type: 'string', description: 'riplh execution layer: auto (default), static (no Chrome), escalate, or browser.' },
  debug: { type: 'boolean', alias: 'd', description: 'Enable debug logging.' },
  agent: {
    type: 'boolean',
    description: 'Emit machine-readable NDJSON output and error envelopes.',
    negativeDescription: 'Disable machine-readable NDJSON output even when stdout is not a TTY.',
  },
}

interface ZodInternal {
  def?: {
    type?: string
    innerType?: ZodInternal
    element?: ZodInternal
    options?: ZodInternal[]
    values?: unknown[]
    out?: ZodInternal
  }
  description?: string
}

/** Unwrap optional/default/nullable/pipe wrappers to the base type; report requiredness. */
function unwrap(schema: ZodInternal | undefined): { base: ZodInternal | undefined, required: boolean } {
  let s = schema
  let required = true
  while (s?.def && s.def.type && WRAPPER_TYPES.has(s.def.type)) {
    if (OPTIONAL_WRAPPERS.has(s.def.type))
      required = false
    const next = s.def.type === 'pipe'
      ? s.def.out
      : s.def.innerType
    if (!next)
      break
    s = next
  }
  return { base: s, required }
}

function descriptionOf(schema: ZodInternal): string | undefined {
  return schema?.description ?? unwrap(schema).base?.description
}

function isComplexJsonField(base: ZodInternal | undefined): boolean {
  const kind = base?.def?.type
  if (kind === 'object' || kind === 'record')
    return true
  if (kind === 'array') {
    const elementKind = unwrap(base?.def?.element).base?.def?.type
    return elementKind !== undefined && JSON_ARRAY_ELEMENT_TYPES.has(elementKind)
  }
  return false
}

/** Text that a union spells as a number or `false`. Anything else stays text for Zod to judge. */
function unionScalar(base: ZodInternal | undefined, text: string): string | number | false {
  const options = (base?.def?.options ?? []).map(option => unwrap(option).base?.def)
  const trimmed = text.trim()
  if (trimmed === 'false' && options.some(def => def?.type === 'literal' && def.values?.includes(false)))
    return false
  if (trimmed !== '' && Number.isFinite(Number(trimmed)) && options.some(def => def?.type === 'number'))
    return Number(trimmed)
  return text
}

function unionHasArrayBranch(base: ZodInternal | undefined): boolean {
  return (base?.def?.options ?? []).some((option) => {
    const type = unwrap(option).base?.def?.type
    return type === 'array' || type === 'tuple'
  })
}

/** A list of plain words, which a caller can also write as a repeated flag. */
function isWordList(field: ZodInternal): boolean {
  const { base } = unwrap(field)
  return base?.def?.type === 'array'
    ? !isComplexJsonField(base)
    : base?.def?.type === 'union' && unionHasArrayBranch(base)
}

function parseJsonFlag(key: string, raw: string): unknown {
  const trimmed = raw.trim()
  if (!trimmed) {
    throw new UnlighthouseError({
      code: ErrorCodes.INPUT_INVALID,
      message: `Invalid JSON for --${key}: expected a JSON value.`,
    })
  }
  try {
    return JSON.parse(trimmed)
  }
  catch (err) {
    throw new UnlighthouseError({
      code: ErrorCodes.INPUT_INVALID,
      message: `Invalid JSON for --${key}: ${err instanceof Error
        ? err.message
        : String(err)}`,
      cause: err,
    })
  }
}

/**
 * Derive citty flags from a command's Zod object input. Booleans project as
 * `--flag`; everything else (string / number / enum / array / object / record)
 * is captured as a string and coerced back on execution (`argsToInput`).
 * Help marks a required field, but citty does not check it: the input schema is
 * the only judge, so a missing flag fails the same way as a missing HTTP field.
 * Keys stay verbatim (camelCase) so the mapping is lossless.
 */
export function cittyFlagsFor(input: z.ZodType): ArgsDef {
  const args: ArgsDef = {}
  if (!(input instanceof z.ZodObject))
    return args
  const shape = input.shape as Record<string, ZodInternal>
  for (const [key, field] of Object.entries(shape)) {
    const { base, required } = unwrap(field)
    const kind = base?.def?.type
    const description = [
      descriptionOf(field),
      required && '(Required)',
    ].filter(Boolean).join(' ')
    const arg: Record<string, unknown> = kind === 'boolean'
      ? { type: 'boolean' }
      : { type: 'string' }
    if (isComplexJsonField(base))
      arg.valueHint = 'json'
    if (description)
      arg.description = description
    args[key] = arg as ArgsDef[string]
  }
  return args
}

/** Rebuild a command input object from the text of its flags, coercing per Zod type. */
export function argsToInput(input: z.ZodType, args: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  if (!(input instanceof z.ZodObject))
    return out
  const shape = input.shape as Record<string, ZodInternal>
  for (const [key, field] of Object.entries(shape)) {
    let value = args[key]
    if (value === undefined)
      continue
    const base = unwrap(field).base
    const kind = base?.def?.type
    if (Array.isArray(value)) {
      value = value.flatMap(text => String(text).split(',')).map(text => text.trim()).filter(Boolean)
    }
    else if (kind === 'number' && typeof value === 'string') {
      value = value.trim() === ''
        ? value
        : Number(value)
    }
    else if (kind === 'boolean' && typeof value === 'string') {
      if (value === 'true' || value === '1')
        value = true
      else if (value === 'false' || value === '0')
        value = false
    }
    else if ((kind === 'object' || kind === 'record') && typeof value === 'string') {
      value = parseJsonFlag(key, value)
    }
    else if (kind === 'array' && typeof value === 'string') {
      const elementKind = unwrap(base?.def?.element).base?.def?.type
      const expectsJson = elementKind !== undefined && JSON_ARRAY_ELEMENT_TYPES.has(elementKind)
      if (expectsJson || value.trim().startsWith('[')) {
        value = parseJsonFlag(key, value)
      }
      else {
        const items = value.split(',').map(s => s.trim()).filter(Boolean)
        value = elementKind === 'number'
          ? items.map(Number)
          : items
      }
    }
    else if (kind === 'union' && typeof value === 'string') {
      const trimmed = value.trim()
      if (trimmed.startsWith('[') || trimmed.startsWith('{'))
        value = parseJsonFlag(key, value)
      else if (value.includes(',') && unionHasArrayBranch(base))
        value = value.split(',').map(s => s.trim()).filter(Boolean)
      else
        value = unionScalar(base, value)
    }
    out[key] = value
  }
  return out
}

export interface CliProjectionOptions {
  handlers: HandlerMap | (() => Promise<HandlerMap>)
  /** Lazily build the per-invocation handler context (storage/core/config). */
  createCtx: () => HandlerCtx | Promise<HandlerCtx>
  /** Render a command's result to stdout (human or agent NDJSON). */
  emit: (cmd: Command, result: unknown) => void | Promise<void>
  /**
   * Terminal error handler — emits the typed error and maps `cmd.exitCodes` to a
   * process exit code. Should not return (call `process.exit`). When omitted the
   * error rethrows to citty's default handler.
   */
  onError?: (cmd: Command, err: unknown) => never | Promise<never>
  /**
   * Called after a subcommand completes successfully. Projected subcommands are
   * one-shot; the host uses this to flush stdout and exit (the built ctx holds a
   * DB handle that would otherwise keep the process alive). Omitted in tests.
   */
  onComplete?: (cmd: Command) => void | Promise<void>
  /** Poll interval in ms when waiting on `scan.status` without a live session. */
  pollIntervalMs?: number
}

interface ScanStatusLike {
  scanId: string
  status: string
  discovered?: number
  scanned?: number
  failed?: number
  skipped?: number
  total?: number
  pausable?: boolean
  startedAt?: string
  completedAt?: string | null
}

async function waitForScanTerminalResult(
  startResult: Record<string, unknown> & { scanId: string },
  ctx: HandlerCtx | undefined,
  handlers: HandlerMap,
  executor: { execute: (name: CommandName, rawInput: unknown, ctxSource: () => Promise<HandlerCtx>) => Promise<unknown> },
  getCtx: () => Promise<HandlerCtx>,
  pollIntervalMs: number,
): Promise<Record<string, unknown>> {
  const session = ctx?.core?.session?.()
  let sessionErr: unknown
  let hasSessionErr = false

  if (session && session.scanId === startResult.scanId) {
    const donePromise = session.done
      ? Promise.resolve(session.done).catch((err) => {
          sessionErr = err
          hasSessionErr = true
        })
      : Promise.resolve()

    const events = session.events as AsyncIterable<unknown> | undefined
    if (events && typeof events[Symbol.asyncIterator] === 'function') {
      for await (const _event of events) {
        // Drain until core closes the iterator after flushing persisted events.
      }
    }
    await donePromise
  }

  let statusResult: ScanStatusLike | undefined
  if ('scan.status' in handlers && handlers['scan.status']) {
    statusResult = await executor.execute('scan.status', { scanId: startResult.scanId }, getCtx) as ScanStatusLike
    if (!session) {
      while (!TERMINAL_SCAN_STATUSES.has(statusResult.status)) {
        await new Promise(resolve => setTimeout(resolve, pollIntervalMs))
        statusResult = await executor.execute('scan.status', { scanId: startResult.scanId }, getCtx) as ScanStatusLike
      }
    }
  }
  else if (session) {
    const stats = session.stats?.()
    statusResult = {
      scanId: startResult.scanId,
      status: session.state(),
      ...(stats
        ? {
            discovered: stats.discovered,
            scanned: stats.scanned,
            failed: stats.failed,
            ...(stats.skipped !== undefined
              ? { skipped: stats.skipped }
              : {}),
            total: stats.total,
          }
        : {}),
    }
  }

  const finalResult = statusResult
    ? {
        ...startResult,
        ...statusResult,
      }
    : startResult

  if (statusResult?.status === 'cancelled') {
    const err = hasSessionErr && sessionErr instanceof UnlighthouseError
      ? sessionErr
      : new UnlighthouseError({
          code: ErrorCodes.SCAN_CANCELLED,
          message: `Scan ${startResult.scanId} was cancelled.`,
          details: { scanId: startResult.scanId, status: statusResult.status },
        })
    return Object.assign(finalResult, { __terminalError: err })
  }

  if (statusResult?.status === 'error') {
    const err = hasSessionErr && sessionErr instanceof UnlighthouseError
      ? sessionErr
      : new UnlighthouseError({
          code: ErrorCodes.INTERNAL,
          message: sessionErr instanceof Error
            ? sessionErr.message
            : `Scan ${startResult.scanId} failed.`,
          details: { scanId: startResult.scanId, status: statusResult.status },
          cause: sessionErr,
        })
    return Object.assign(finalResult, { __terminalError: err })
  }

  return finalResult
}

function buildCommandArgs(name: CommandName, flags: ArgsDef): ArgsDef {
  const commandArgs: ArgsDef = { ...flags }
  if (name === 'query.sql') {
    commandArgs.file = { type: 'string', description: 'Read the SQL query from a UTF-8 file.' }
    commandArgs.stdin = { type: 'boolean', description: 'Read the SQL query from piped stdin.' }
  }
  for (const [key, def] of Object.entries(SHARED_CONTEXT_FLAGS)) {
    if (!(key in commandArgs))
      commandArgs[key] = def
  }
  return commandArgs
}

async function resolveQuerySqlCliInput(
  raw: Record<string, unknown>,
  args: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const filePath = typeof args.file === 'string' && args.file.trim()
    ? args.file.trim()
    : undefined
  const useStdin = args.stdin === true
  const hasInlineSql = typeof raw.sql === 'string' && raw.sql.trim().length > 0
  const hasSchema = raw.schema === true
  const sourceCount = Number(hasInlineSql) + Number(Boolean(filePath)) + Number(useStdin) + Number(hasSchema)

  if (sourceCount > 1) {
    throw new UnlighthouseError({
      code: ErrorCodes.INPUT_INVALID,
      message: 'Specify only one SQL input source: --sql, --file, --stdin, or --schema.',
    })
  }

  if (filePath) {
    const { readFile } = await import('node:fs/promises')
    const content = await readFile(filePath, 'utf8')
    return { ...raw, sql: content }
  }

  if (useStdin) {
    if (process.stdin.isTTY) {
      throw new UnlighthouseError({
        code: ErrorCodes.INPUT_INVALID,
        message: '--stdin requires piped input (stdin is a TTY).',
      })
    }
    const chunks: Buffer[] = []
    for await (const chunk of process.stdin) {
      chunks.push(Buffer.isBuffer(chunk)
        ? chunk
        : Buffer.from(chunk))
    }
    return {
      ...raw,
      sql: Buffer.concat(chunks).toString('utf8'),
    }
  }

  return raw
}

function leafCommand(name: CommandName, cmd: Command, flags: ArgsDef, opts: CliProjectionOptions): CommandDef {
  const verb = cmd.name.split('.').pop() ?? cmd.name
  const commandArgs = buildCommandArgs(name, flags)
  const isList = (key: string) => key in cmd.input.shape && isWordList(cmd.input.shape[key] as ZodInternal)
  return {
    meta: { name: verb, description: cmd.description },
    args: commandArgs,
    async run({ rawArgs }) {
      try {
        const args = readFlags(rawArgs, commandArgs, isList)
        const { createCommandExecutor } = await import('@unlighthouse/core/api/handlers')
        const handlers = typeof opts.handlers === 'function'
          ? await opts.handlers()
          : opts.handlers
        const executor = createCommandExecutor({ handlers })
        let resolvedCtx: HandlerCtx | undefined
        const getCtx = async () => {
          resolvedCtx ??= await opts.createCtx()
          return resolvedCtx
        }
        let raw = argsToInput(cmd.input, args)
        if (name === 'query.sql')
          raw = await resolveQuerySqlCliInput(raw, args)
        const result = await executor.execute(name, raw, getCtx)

        if (name === 'scan.start') {
          const finalWithErr = await waitForScanTerminalResult(
            result as Record<string, unknown> & { scanId: string },
            resolvedCtx,
            handlers,
            executor,
            getCtx,
            opts.pollIntervalMs ?? 100,
          )
          const terminalError = (finalWithErr as { __terminalError?: unknown }).__terminalError
          if ('__terminalError' in finalWithErr)
            delete (finalWithErr as { __terminalError?: unknown }).__terminalError
          await opts.emit(cmd, finalWithErr)
          if (terminalError)
            throw terminalError
          await opts.onComplete?.(cmd)
          return finalWithErr
        }

        if (isAsyncIterable(result)) {
          for await (const chunk of result)
            await opts.emit(cmd, chunk)
        }
        else {
          await opts.emit(cmd, result)
          const failure = cmd.failure?.(result)
          if (failure)
            throw new UnlighthouseError({ code: failure })
        }
        await opts.onComplete?.(cmd)
        return result
      }
      catch (err) {
        if (opts.onError)
          await opts.onError(cmd, err)
        throw err
      }
    },
  }
}

function insertNested(root: Record<string, CommandDef>, parts: string[], leaf: CommandDef, cmd: Command): void {
  if (parts.length === 1) {
    root[parts[0]!] = leaf
    return
  }
  const [head, ...rest] = parts
  const existing = root[head!] as (CommandDef & { subCommands?: Record<string, CommandDef> }) | undefined
  const parent = existing ?? {
    meta: { name: head!, description: `${head} commands` },
    subCommands: {} as Record<string, CommandDef>,
  }
  ;(parent as { subCommands: Record<string, CommandDef> }).subCommands ??= {}
  insertNested((parent as { subCommands: Record<string, CommandDef> }).subCommands, rest, leaf, cmd)
  root[head!] = parent
}

/**
 * Build the citty subcommand tree plus a flat name -> flags map for the parity
 * test. Respects `cmd.cli.hidden`.
 */
export function projectCliCommands(opts: CliProjectionOptions): {
  subCommands: Record<string, CommandDef>
  leafFlagsByName: Map<string, ArgsDef>
} {
  const subCommands: Record<string, CommandDef> = {}
  const leafFlagsByName = new Map<string, ArgsDef>()
  for (const [name, cmd] of commandEntries()) {
    if (cmd.cli?.hidden)
      continue
    const flags = cittyFlagsFor(cmd.input)
    leafFlagsByName.set(name, flags)
    insertNested(subCommands, name.split('.'), leafCommand(name, cmd, flags, opts), cmd)
  }
  return { subCommands, leafFlagsByName }
}
