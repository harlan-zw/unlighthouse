import type {
  Command,
  CommandInput,
  CommandName,
  CommandOutput,
  CommandRegistry,
} from '@unlighthouse/contracts/commands'
import type { z } from 'zod'
import type { Handler, HandlerCtx, HandlerMap } from './types'
import { ErrorCodes, UnlighthouseError } from '@unlighthouse/contracts/errors'

export type HandlerCtxSource = HandlerCtx | (() => HandlerCtx | Promise<HandlerCtx>)

export type CommandExecution<K extends CommandName>
  = | CommandOutput<CommandRegistry[K]>
    | AsyncIterable<CommandOutput<CommandRegistry[K]>>

export interface CreateCommandExecutorOptions {
  handlers: Readonly<HandlerMap>
}

export interface CommandExecutor {
  execute: <K extends CommandName>(
    name: K,
    rawInput: unknown,
    ctx: HandlerCtxSource,
  ) => Promise<CommandExecution<K>>
}

const MAX_REPORTED_ISSUES = 5

function describeIssue(issue: z.core.$ZodIssue): string {
  const reason = issue.code === 'invalid_union' && issue.errors.length > 0
    ? [
        ...new Set(issue.errors.flat().map(branch => branch.message)),
      ].join(' or ')
    : issue.message
  return issue.path.length > 0
    ? `${issue.path.join('.')}: ${reason}`
    : reason
}

/** Name each rejected field, so that a caller can correct the call from the message alone. */
function describeIssues(issues: readonly z.core.$ZodIssue[]): string {
  // A misspelt key also makes the right key look missing, so say the cause first.
  const ordered = [...issues].sort((a, b) => Number(b.code === 'unrecognized_keys') - Number(a.code === 'unrecognized_keys'))
  const reported = ordered.slice(0, MAX_REPORTED_ISSUES).map(describeIssue).join('; ')
  return issues.length > MAX_REPORTED_ISSUES
    ? `${reported}; and ${issues.length - MAX_REPORTED_ISSUES} more`
    : reported
}

/** Validate raw transport input against the command bound to its handler. */
export function parseHandlerInput<C extends Command>(handler: Handler<C>, raw: unknown): CommandInput<C> {
  const parsed = handler.command.input.safeParse(raw)
  if (!parsed.success) {
    throw new UnlighthouseError({
      code: ErrorCodes.INPUT_INVALID,
      message: `${handler.command.name}: input validation failed. ${describeIssues(parsed.error.issues)}`,
      details: { issues: parsed.error.issues },
    })
  }
  return parsed.data as CommandInput<C>
}

/**
 * Bind the canonical handler map behind one transport-neutral execution seam.
 *
 * Input is validated before a lazy request context is resolved. Streaming
 * results pass through untouched so each transport retains ownership of
 * iteration, cancellation, serialization, and error presentation.
 */
export function createCommandExecutor(opts: CreateCommandExecutorOptions): CommandExecutor {
  return {
    async execute<K extends CommandName>(name: K, rawInput: unknown, ctxSource: HandlerCtxSource): Promise<CommandExecution<K>> {
      const handler: Handler<CommandRegistry[K]> = opts.handlers[name]
      const input = parseHandlerInput(handler, rawInput)
      const ctx = typeof ctxSource === 'function'
        ? await ctxSource()
        : ctxSource
      return handler.run(input, ctx)
    },
  }
}
