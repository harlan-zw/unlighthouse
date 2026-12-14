// MCP projection of the command registry.
// Mirrors @unlighthouse/core/api/http.ts but emits MCP tools.

import type { Server } from '@modelcontextprotocol/sdk/server/index.js'
import type { McpError } from '@modelcontextprotocol/sdk/types.js'
import type { Command, CommandName } from '@unlighthouse/contracts/commands'
import type { UnlighthouseErrorEnvelopeError } from '@unlighthouse/contracts/errors'
import type { HandlerCtx, HandlerMap } from '@unlighthouse/core/api/handlers'
import { commandEntries } from '@unlighthouse/contracts/commands'
import { createErrorEnvelope } from '@unlighthouse/contracts/errors'
import { createCommandExecutor } from '@unlighthouse/core/api/handlers'
import { z } from 'zod'

/**
 * Per-request ctx factory. Symmetric with the HTTP router: hosts use this to
 * mint a request-scoped `HandlerCtx` from MCP `extra` (transport-bound state,
 * auth, etc.). Throw `UnlighthouseError` to short-circuit with a typed code.
 */
export type McpHandlerCtxFactory = (req: { name: string, arguments: unknown }, extra: unknown) => HandlerCtx | Promise<HandlerCtx>

export interface CreateMcpServerOptions {
  /** Host-resolved SDK URLs. The SDK remains optional until the server starts. */
  runtime?: { server: string, types: string, stdio: string }
  handlers: HandlerMap
  /** Static ctx (single-tenant) or a factory invoked per tool call (multi-tenant). */
  ctx: HandlerCtx | McpHandlerCtxFactory
  /** Server identity for MCP handshake. Defaults to { name: 'unlighthouse', version: '1.0.0' }. */
  identity?: { name?: string, version?: string }
  /** Include plain internal error messages. Defaults to false. */
  exposeInternal?: boolean
}

// Map UnlighthouseError.code → MCP error code.
function mcpErrorCodeForCode(code: string, ErrorCode: typeof import('@modelcontextprotocol/sdk/types.js')['ErrorCode']): number {
  if (code === 'NOT_SUPPORTED')
    return ErrorCode.MethodNotFound
  if (code === 'INPUT_INVALID' || code === 'CONFIG_INVALID')
    return ErrorCode.InvalidParams
  return ErrorCode.InternalError
}

function formatMcpErrorMessage(e: UnlighthouseErrorEnvelopeError): string {
  const parts = [`[${e.code}] ${rewriteMcpCommandRefs(e.message)}`]
  if (e.suggestion)
    parts.push(`Suggestion: ${rewriteMcpCommandRefs(e.suggestion)}`)
  if (e.docsUrl)
    parts.push(`Docs: ${e.docsUrl}`)
  return parts.join('\n')
}

function toMcpError(err: unknown, sdk: typeof import('@modelcontextprotocol/sdk/types.js'), exposeInternal = false): McpError {
  const envelope = createErrorEnvelope(err, {
    exposeInternal,
  })
  return new sdk.McpError(
    mcpErrorCodeForCode(envelope.error.code, sdk.ErrorCode),
    formatMcpErrorMessage(envelope.error),
    envelope,
  )
}

function toolNameFor(cmd: Command): string {
  return cmd.mcp?.name ?? cmd.name.replaceAll('.', '_')
}

const commandRefPairs = commandEntries()
  .filter(([, cmd]) => !cmd.mcp?.hidden)
  .map(([name, cmd]) => [
    name,
    toolNameFor(cmd),
  ] as const)
  .filter(([name, toolName]) => name !== toolName)

const COMMAND_TO_TOOL = new Map<string, string>(commandRefPairs)

const commandRefAlternation = [
  ...COMMAND_TO_TOOL.keys(),
]
  .sort((a, b) => b.length - a.length)
  .map(n => n.replaceAll('.', '\\.'))
  .join('|')

const COMMAND_REF_PATTERN = commandRefAlternation.length > 0
  ? new RegExp(`(?<![A-Za-z0-9_./-])(${commandRefAlternation})(?![A-Za-z0-9_-]|\\.[A-Za-z0-9_])`, 'g')
  : null

function rewriteMcpCommandRefs(text: string): string {
  if (!COMMAND_REF_PATTERN)
    return text
  return text.replace(COMMAND_REF_PATTERN, match => COMMAND_TO_TOOL.get(match) ?? match)
}

function toJsonSchema(schema: z.ZodType): Record<string, unknown> {
  const json = Object.fromEntries(Object.entries(z.toJSONSchema(schema)))
  // Strip $schema — MCP clients don't need it and some reject extra keys.
  if ('$schema' in json)
    delete json.$schema
  return json
}

export async function createMcpServer(opts: CreateMcpServerOptions): Promise<Server> {
  const serverModule = opts.runtime?.server ?? '@modelcontextprotocol/sdk/server/index.js'
  const typesModule = opts.runtime?.types ?? '@modelcontextprotocol/sdk/types.js'
  const { Server } = await import(serverModule) as typeof import('@modelcontextprotocol/sdk/server/index.js')
  const sdk = await import(typesModule) as typeof import('@modelcontextprotocol/sdk/types.js')
  const { CallToolRequestSchema, ErrorCode, ListToolsRequestSchema, McpError } = sdk
  const { handlers, ctx: ctxOpt, identity } = opts
  const ctxFactory: McpHandlerCtxFactory
    = typeof ctxOpt === 'function'
      ? ctxOpt
      : () => ctxOpt
  const executor = createCommandExecutor({ handlers })

  const server = new Server(
    {
      name: identity?.name ?? 'unlighthouse',
      version: identity?.version ?? '1.0.0',
    },
    {
      capabilities: {
        tools: {},
      },
    },
  )

  // Build tool list + reverse map (tool name → command name) once.
  const toolToCommand = new Map<string, CommandName>()
  const tools: Array<{ name: string, description: string, inputSchema: Record<string, unknown> }> = []

  for (const [name, cmd] of commandEntries()) {
    if (cmd.mcp?.hidden)
      continue
    const toolName = toolNameFor(cmd)
    toolToCommand.set(toolName, name)
    tools.push({
      name: toolName,
      description: rewriteMcpCommandRefs(cmd.description),
      inputSchema: toJsonSchema(cmd.input),
    })
  }

  server.setRequestHandler(ListToolsRequestSchema, async () => {
    return { tools }
  })

  server.setRequestHandler(CallToolRequestSchema, async (req, extra) => {
    const toolName = req.params.name
    const commandName = toolToCommand.get(toolName)
    if (!commandName)
      throw new McpError(ErrorCode.MethodNotFound, `Unknown tool: ${toolName}`)

    const handler = handlers[commandName]
    if (!handler)
      throw new McpError(ErrorCode.MethodNotFound, `No handler for ${commandName}`)

    try {
      const result = await executor.execute(
        commandName,
        req.params.arguments ?? {},
        () => ctxFactory({ name: req.params.name, arguments: req.params.arguments }, extra),
      )

      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(result),
          },
        ],
      }
    }
    catch (err) {
      throw toMcpError(err, sdk, opts.exposeInternal)
    }
  })

  return server
}
