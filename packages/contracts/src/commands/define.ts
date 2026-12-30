// Command<I, O> type + defineCommand helper.
// See v1.md §"Command registry" (lines 706–937).

import type { z } from 'zod'
import type { ErrorCode } from '../errors'
import { closeObjects } from './close-objects'

export interface CommandExample<I, O> {
  description?: string
  input: I
  output: O
}

export interface CommandHttpProjection {
  /** Override default `POST /api/<namespace>/<verb>` convention. */
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE'
  /** Override default path. Defaults to `/api/<namespace>/<verb>`. */
  path?: string
}

export interface CommandMcpProjection {
  /** Override the MCP tool name. Defaults to dot→underscore of `name`. */
  name?: string
  /** Hide from the MCP tool registry. */
  hidden?: boolean
}

/**
 * What a command does to the world.
 *
 * - `read`: changes nothing that is stored.
 * - `write`: adds or changes stored data. The caller can put it back.
 * - `destroy`: deletes stored data for good.
 * - `scan`: audits a site, which costs time, requests, and stored results.
 */
export type CommandEffect = 'read' | 'write' | 'destroy' | 'scan'

/**
 * A tool that an agent can call must not delete on the first call. Its input
 * takes `confirm`, the text that its own preview returned.
 */
type EffectFacts<Input extends z.ZodObject>
  = | { effect: 'read' | 'write' | 'scan' }
    | { effect: 'destroy', mcp: { hidden: true } }
    | (Input['shape'] extends { confirm: z.ZodOptional<z.ZodString> } ? { effect: 'destroy' } : never)

export interface CommandCliProjection {
  /** Hide from CLI help / citty registration. */
  hidden?: boolean
}

/**
 * The canonical Command shape. Inputs / outputs are Zod schemas; projections
 * to HTTP, MCP, and CLI are derived from the schemas + the per-transport hints.
 */
interface CommandDeclaration<
  IName extends string = string,
  Input extends z.ZodObject = z.ZodObject,
  Output extends z.ZodType = z.ZodType,
> {
  /** Dot-namespaced name — `scan.start`, `query.routes`, etc. */
  name: IName
  /** One-line description used by `--help` AND the MCP tool description. */
  description: string
  effect: CommandEffect
  /** `defineCommand` closes every object in this schema, so an unknown key is an error. */
  input: Input
  output: Output
  /** Handler returns `AsyncIterable<Output>` instead of a single value. */
  streaming?: boolean
  examples?: CommandExample<z.infer<Input>, z.infer<Output>>[]
  /** CLI: structured-error code → process exit code. */
  exitCodes?: Partial<Record<ErrorCode, number>>
  http?: CommandHttpProjection
  mcp?: CommandMcpProjection
  cli?: CommandCliProjection
  /** SaaS auth middleware: required scopes/permissions for this command. */
  permissions?: string[]
}

export interface Command<
  IName extends string = string,
  Input extends z.ZodObject = z.ZodObject,
  Output extends z.ZodType = z.ZodType,
> extends CommandDeclaration<IName, Input, Output> {
  /**
   * The error code that a negative answer stands for. HTTP and MCP return the
   * answer. The CLI prints it, then exits with the code from `exitCodes`.
   */
  failure?: (output: unknown) => ErrorCode | null
}

type CommandDefinition<IName extends string, Input extends z.ZodObject, Output extends z.ZodType>
  = CommandDeclaration<IName, Input, Output>
    & EffectFacts<Input>
    & { failure?: (output: z.infer<Output>) => ErrorCode | null }

/** Preserves precise generic types for inference, and closes the input. */
export function defineCommand<
  IName extends string,
  Input extends z.ZodObject,
  Output extends z.ZodType,
>(cmd: CommandDefinition<IName, Input, Output> & { streaming: true }): Command<IName, Input, Output> & { streaming: true }
export function defineCommand<
  IName extends string,
  Input extends z.ZodObject,
  Output extends z.ZodType,
>(cmd: CommandDefinition<IName, Input, Output>): Command<IName, Input, Output>
export function defineCommand(cmd: Command): Command {
  return {
    ...cmd,
    input: closeObjects(cmd.input),
  }
}

/** Convenience type alias: a command's input type. */
export type CommandInput<C> = C extends Command<string, infer I, z.ZodType>
  ? z.infer<I>
  : never

/** Convenience type alias: a command's output type. */
export type CommandOutput<C> = C extends Command<string, z.ZodObject, infer O>
  ? z.infer<O>
  : never

export function isAsyncIterable(value: unknown): value is AsyncIterable<unknown> {
  if (value === null || (typeof value !== 'object' && typeof value !== 'function'))
    return false
  return Symbol.asyncIterator in value && typeof value[Symbol.asyncIterator] === 'function'
}
