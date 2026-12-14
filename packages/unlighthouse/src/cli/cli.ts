import type { Command } from '@unlighthouse/contracts/commands'
import { runMain } from 'citty'
import { version } from '../../package.json'
import { emitError, exitCodeForError, isAgentMode, stampSchema, writeNdjson } from './agent-mode'
import { buildCli } from './createCli'
import { formatQuerySqlHuman } from './sql-format'

export interface CliEntryOptions {
  argv?: string[]
  env?: NodeJS.ProcessEnv
}

// Subcommands point storage at the same --site/--root the scan ran under.
function argFromArgv(argv: string[], name: string): string | undefined {
  const flag = `--${name}`
  const idx = argv.indexOf(flag)
  const next = idx !== -1
    ? argv[idx + 1]
    : undefined
  if (next && !next.startsWith('-'))
    return next
  const eq = argv.find(a => a.startsWith(`${flag}=`))
  return eq
    ? eq.slice(flag.length + 1)
    : undefined
}

/** Build the CLI command without parsing arguments or touching process lifecycle. */
export function createCliCommand(options: CliEntryOptions = {}) {
  const argv = options.argv ?? process.argv.slice(2)
  const env = options.env ?? process.env
  const agent = isAgentMode(argv)

  async function emit(cmd: Command, result: unknown): Promise<void> {
    if (agent) {
      writeNdjson(stampSchema(cmd.name, result))
      return
    }
    if (cmd.name === 'query.sql') {
      const formatted = formatQuerySqlHuman(result)
      if (formatted !== null) {
        process.stdout.write(formatted)
        return
      }
    }
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`)
  }

  let activeCtx: {
    auditor?: { close?: () => Promise<void> | void }
    storage?: { db?: unknown }
  } | undefined

  async function closeActiveCtx(): Promise<void> {
    await activeCtx?.auditor?.close?.()
    const db = activeCtx?.storage?.db
    if (db && typeof db === 'object' && 'close' in db && typeof db.close === 'function')
      await db.close()
  }

  async function onError(cmd: Command, err: unknown): Promise<never> {
    emitError(err, agent, env)
    await closeActiveCtx()
    process.exit(exitCodeForError(err, cmd))
  }

  // Projected subcommands are one-shot; the ctx holds a DB handle (and optional
  // riplh Layer 2 browser) that keeps the loop alive, so close cleanly and exit.
  async function onComplete(): Promise<void> {
    await closeActiveCtx()
    await new Promise<void>(resolve => process.stdout.write('', () => resolve()))
    process.exit(0)
  }

  return buildCli({
    version,
    argv,
    agentMode: agent,
    env,
    runRoot: async (rootOptions) => {
      try {
        const { runCliRoot } = await import('./root-runtime')
        await runCliRoot(rootOptions, { argv, env })
      }
      catch (err) {
        emitError(err, agent, env)
        process.exit(exitCodeForError(err))
      }
    },
    projection: {
      handlers: async () => {
        const { createHandlers } = await import('@unlighthouse/core/api/handlers')
        return createHandlers()
      },
      createCtx: async () => {
        const { buildCliContext } = await import('./ctx')
        const ctx = await buildCliContext({
          site: argFromArgv(argv, 'site'),
          root: argFromArgv(argv, 'root'),
          auditor: argFromArgv(argv, 'auditor'),
          layer: argFromArgv(argv, 'layer'),
          debug: argv.includes('--debug') || argv.includes('-d'),
          env,
        })
        activeCtx = ctx
        return ctx
      },
      emit,
      onError,
      onComplete,
    },
  })
}

/** Run the executable CLI entrypoint. Importing this module does not run it. */
export async function runCli(options: CliEntryOptions = {}): Promise<void> {
  const argv = options.argv ?? process.argv.slice(2)
  await runMain(createCliCommand({ ...options, argv }), { rawArgs: argv })
}
