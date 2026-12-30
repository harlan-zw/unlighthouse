// Reads the tokens of a projected subcommand. citty drops a flag that it does
// not know, keeps the last of two values, and ignores a left-over word, so a
// typo would run the command with its defaults. Here each of them is an error.

import type { ArgsDef, CommandDef } from 'citty'
import { parseArgs } from 'node:util'
import { ErrorCodes, UnlighthouseError } from '@unlighthouse/contracts/errors'

interface Flag {
  key: string
  isBoolean: boolean
}

const TRUE_TEXT = new Set(['true', '1'])
const FALSE_TEXT = new Set(['false', '0'])

function toKebabCase(key: string): string {
  return key.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase()
}

function toCamelCase(key: string): string {
  return key.replace(/-([a-z0-9])/g, (_, ch: string) => ch.toUpperCase())
}

function usageError(message: string, suggestion?: string): UnlighthouseError {
  return new UnlighthouseError({ code: ErrorCodes.INPUT_INVALID, message, suggestion })
}

/** Every accepted spelling of every flag: the key, its camelCase and kebab-case form, and its aliases. */
function spellings(args: ArgsDef): Map<string, Flag> {
  return new Map(Object.entries(args).flatMap(([key, def]) => {
    const aliases = 'alias' in def && def.alias
      ? [def.alias].flat()
      : []
    const flag: Flag = { key, isBoolean: def.type === 'boolean' }
    return [
      key,
      toKebabCase(key),
      toCamelCase(key),
      ...aliases,
    ].map(name => [name, flag] as const)
  }))
}

function tokenize(argv: string[], flags: Map<string, Flag>) {
  const options = Object.fromEntries([...flags].map(([name, { isBoolean }]) => [
    name,
    {
      type: isBoolean ? 'boolean' as const : 'string' as const,
      ...(name.length === 1
        ? { short: name }
        : {}),
    },
  ]))
  return parseArgs({
    args: argv,
    options,
    strict: false,
    allowPositionals: true,
    tokens: true,
  }).tokens
}

type OptionToken = Extract<ReturnType<typeof tokenize>[number], { kind: 'option' }>

function findFlag({ name }: OptionToken, flags: Map<string, Flag>): (Flag & { negated: boolean }) | undefined {
  const flag = flags.get(name)
  if (flag)
    return { ...flag, negated: false }
  const positive = name.startsWith('no-')
    ? flags.get(name.slice(3))
    : undefined
  return positive?.isBoolean
    ? { ...positive, negated: true }
    : undefined
}

function readBoolean({ rawName, value }: OptionToken, negated: boolean): boolean {
  if (value === undefined)
    return !negated
  const text = String(value)
  if (!negated && TRUE_TEXT.has(text))
    return true
  if (!negated && FALSE_TEXT.has(text))
    return false
  throw usageError(`${rawName}=${text} is not a boolean.`, `Write ${rawName}, ${rawName}=false, or leave it out.`)
}

function readString({ rawName, value, inlineValue }: OptionToken): string {
  if (typeof value !== 'string')
    throw usageError(`${rawName} needs a value.`)
  // The next token was taken as the value, but it reads as a flag.
  if (!inlineValue && value.length > 1 && value.startsWith('-'))
    throw usageError(`${rawName} needs a value, but the next word is ${value}.`, `Write ${rawName}=${value} if that is the value.`)
  return value
}

/** Read the tokens after a command name. `isList` says which flags a caller can repeat. */
export function readFlags(
  argv: string[],
  args: ArgsDef,
  isList: (key: string) => boolean,
): Record<string, string | boolean | string[]> {
  const flags = spellings(args)
  const values: Record<string, string | boolean | string[]> = {}
  for (const token of tokenize(argv, flags)) {
    if (token.kind === 'option-terminator')
      continue
    if (token.kind === 'positional')
      throw usageError(`Unexpected word "${token.value}".`, 'Write a value with its flag, such as --flag=value.')
    const flag = findFlag(token, flags)
    if (!flag)
      throw usageError(`Unknown flag ${token.rawName}.`, `Flags: ${Object.keys(args).map(key => `--${key}`).join(', ')}.`)
    const value = flag.isBoolean
      ? readBoolean(token, flag.negated)
      : readString(token)
    const earlier = values[flag.key]
    if (earlier === undefined)
      values[flag.key] = value
    else if (isList(flag.key) && typeof value === 'string')
      values[flag.key] = [earlier as string | string[], value].flat()
    else
      throw usageError(`${token.rawName} appears twice.`)
  }
  return values
}

/** Read the flags that every command shares, wherever they are on the line. */
export function readSharedFlags(argv: string[], shared: ArgsDef): Record<string, string | boolean | undefined> {
  const flags = spellings(shared)
  return Object.fromEntries(tokenize(argv, flags).flatMap((token) => {
    const flag = token.kind === 'option'
      ? findFlag(token, flags)
      : undefined
    if (!flag)
      return []
    return [
      [
        flag.key,
        flag.isBoolean
          ? readBoolean(token as OptionToken, flag.negated)
          : readString(token as OptionToken),
      ],
    ]
  }))
}

/**
 * Check the words that lead to a command. A flag in front of the command name
 * reaches the command only when every command shares it.
 */
export function checkCommandPath(root: CommandDef, argv: string[], shared: ArgsDef): void {
  const sharedFlags = spellings(shared)
  let command = root
  let unread: OptionToken | undefined
  const path = ['unlighthouse']
  const commandsOf = (def: CommandDef) => def.subCommands as Record<string, CommandDef> | undefined
  const listCommands = () => `Commands: ${Object.keys(commandsOf(command) ?? {}).join(', ')}.`

  for (const token of tokenize(argv, spellings({
    ...root.args as ArgsDef,
    ...shared,
  }))) {
    const commands = commandsOf(command)
    if (!commands)
      return
    if (token.kind === 'option' && !findFlag(token, sharedFlags))
      unread ??= token
    if (token.kind !== 'positional')
      continue
    const next = Object.hasOwn(commands, token.value)
      ? commands[token.value]
      : undefined
    if (!next)
      throw usageError(`Unknown command "${token.value}".`, listCommands())
    if (unread)
      throw usageError(`${unread.rawName} comes before "${token.value}", which does not read it.`, 'Write the flag after the command name.')
    command = next
    path.push(token.value)
  }
  if (!command.run)
    throw usageError(`"${path.join(' ')}" needs a command.`, listCommands())
}
