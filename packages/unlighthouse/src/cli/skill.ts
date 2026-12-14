import type { CommandDef } from 'citty'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { cp, mkdir, mkdtemp, readdir, readFile, rename, rm, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { ErrorCodes, UnlighthouseError } from '@unlighthouse/contracts/errors'
import { defineCommand } from 'citty'
import { emitError, exitCodeForError, writeNdjson } from './agent-mode'

export const SKILL_NAME = 'unlighthouse'

export const SKILL_AGENTS = ['claude', 'codex'] as const
export type SkillAgent = typeof SKILL_AGENTS[number]

const AGENT_DIRECTORIES: Record<SkillAgent, string> = {
  claude: '.claude',
  codex: '.codex',
}

export interface SkillInstallation {
  agent: SkillAgent
  source: string
  destination: string
  digest: string
}

export type SkillInstallResult
  = | { _tag: 'Ok', installation: SkillInstallation }
    | { _tag: 'Err', reason: 'source_missing' | 'write_failed', message: string }

export type SkillInstallationState
  = | { state: 'not-installed', agent: SkillAgent, destination: string }
    | { state: 'current' | 'stale', agent: SkillAgent, destination: string, installedDigest: string, packagedDigest: string }
    | { state: 'unavailable', agent: SkillAgent, destination: string, message: string }

function isErrnoCode(cause: unknown, codes: readonly string[]): boolean {
  return cause !== null
    && typeof cause === 'object'
    && 'code' in cause
    && typeof cause.code === 'string'
    && codes.includes(cause.code)
}

async function renameWithRetry(from: string, to: string, attempts = 5): Promise<void> {
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      await rename(from, to)
      return
    }
    catch (cause: unknown) {
      if (attempt === attempts - 1 || !isErrnoCode(cause, ['EPERM', 'EBUSY', 'EACCES']))
        throw cause
      await new Promise(resolve => setTimeout(resolve, 25 * (attempt + 1)))
    }
  }
}

/**
 * The skill ships inside the `unlighthouse` package next to `dist/`.
 * Walk upward from the module location so dev source (`src/cli/`), built entry
 * (`dist/cli/`), and code-split chunks (`dist/`) all locate `skills/unlighthouse`.
 */
export function skillSourceDirectory(moduleUrl: string = import.meta.url): string {
  let current = path.dirname(fileURLToPath(moduleUrl))
  for (let depth = 0; depth < 5; depth++) {
    const candidate = path.join(current, 'skills', SKILL_NAME)
    if (existsSync(path.join(candidate, 'SKILL.md')))
      return candidate
    const parent = path.dirname(current)
    if (parent === current)
      break
    current = parent
  }
  return path.join(path.dirname(fileURLToPath(moduleUrl)), '..', '..', 'skills', SKILL_NAME)
}

export function skillDestination(homeDirectory: string, agent: SkillAgent): string {
  return path.join(homeDirectory, AGENT_DIRECTORIES[agent], 'skills', SKILL_NAME)
}

async function skillDigest(directory: string): Promise<string> {
  const hash = createHash('sha256')
  async function read(relative: string): Promise<void> {
    const entries = await readdir(path.join(directory, relative), { withFileTypes: true })
    entries.sort((a, b) => a.name.localeCompare(b.name))
    for (const entry of entries) {
      if (entry.name.startsWith('.'))
        continue
      const name = relative
        ? `${relative}/${entry.name}`
        : entry.name
      if (entry.isDirectory()) {
        await read(name)
      }
      else if (entry.isFile()) {
        hash.update(name).update('\0').update(await readFile(path.join(directory, name))).update('\0')
      }
      else {
        throw new Error(`The skill contains an unsupported file at ${name}.`)
      }
    }
  }
  await read('')
  return hash.digest('hex')
}

export async function inspectSkillInstallation(options: {
  agent: SkillAgent
  homeDirectory: string
  sourceDirectory?: string
  target?: string
}): Promise<SkillInstallationState> {
  const destination = options.target
    ? path.join(options.target, SKILL_NAME)
    : skillDestination(options.homeDirectory, options.agent)
  let exists: boolean
  try {
    await stat(destination)
    exists = true
  }
  catch (cause: unknown) {
    if (isErrnoCode(cause, ['ENOENT'])) {
      exists = false
    }
    else {
      return {
        state: 'unavailable',
        agent: options.agent,
        destination,
        message: cause instanceof Error
          ? cause.message
          : String(cause),
      }
    }
  }
  if (!exists)
    return { state: 'not-installed', agent: options.agent, destination }
  const source = options.sourceDirectory ?? skillSourceDirectory()
  return Promise.all([
    skillDigest(destination),
    skillDigest(source),
  ])
    .then(([installedDigest, packagedDigest]): SkillInstallationState => ({
      state: installedDigest === packagedDigest
        ? 'current'
        : 'stale',
      agent: options.agent,
      destination,
      installedDigest,
      packagedDigest,
    }))
    .catch((cause: unknown): SkillInstallationState => ({
      state: 'unavailable',
      agent: options.agent,
      destination,
      message: cause instanceof Error
        ? cause.message
        : String(cause),
    }))
}

async function replaceSkill(source: string, destination: string): Promise<string> {
  await mkdir(path.dirname(destination), { recursive: true })
  const staging = await mkdtemp(path.join(path.dirname(destination), '.unlighthouse-skill-'))
  const candidate = path.join(staging, 'candidate')
  const backup = path.join(staging, 'previous')
  const digest = await cp(source, candidate, { recursive: true, force: true })
    .then(() => skillDigest(candidate))
    .catch(async (cause: unknown) => {
      await rm(staging, { recursive: true, force: true })
      throw cause
    })
  const previous = await renameWithRetry(destination, backup)
    .then(() => 'moved' as const)
    .catch(async (cause: unknown) => {
      if (isErrnoCode(cause, ['ENOENT']))
        return 'absent' as const
      await rm(staging, { recursive: true, force: true })
      throw cause
    })
  await renameWithRetry(candidate, destination).catch(async (cause: unknown) => {
    // Keep the backup if restoration itself fails, so recovery remains possible.
    if (previous === 'moved')
      await renameWithRetry(backup, destination)
    await rm(staging, { recursive: true, force: true })
    throw cause
  })
  await rm(staging, { recursive: true, force: true })
  return digest
}

export async function installSkill(options: {
  agent: SkillAgent
  homeDirectory: string
  target?: string
  sourceDirectory?: string
}): Promise<SkillInstallResult> {
  const source = options.sourceDirectory ?? skillSourceDirectory()
  const readable = await stat(source).catch(() => {
    // Missing and unreadable source directories need the same repair message below.
    return null
  })
  if (!readable?.isDirectory()) {
    return {
      _tag: 'Err',
      reason: 'source_missing',
      message: `The packaged skill is missing at ${source}. Reinstall unlighthouse, then run the command again.`,
    }
  }

  const destination = options.target
    ? path.join(options.target, SKILL_NAME)
    : skillDestination(options.homeDirectory, options.agent)
  return replaceSkill(source, destination)
    .then((digest): SkillInstallResult => ({
      _tag: 'Ok',
      installation: {
        agent: options.agent,
        source,
        destination,
        digest,
      },
    }))
    .catch((cause: unknown): SkillInstallResult => {
      const detail = cause instanceof Error
        ? cause.message
        : String(cause)
      return {
        _tag: 'Err',
        reason: 'write_failed',
        message: `Could not write the skill to ${destination}: ${detail}`,
      }
    })
}

function parseSkillClients(raw: unknown, target: string | undefined): SkillAgent[] {
  if (raw == null || raw === '' || raw === 'all') {
    return target
      ? ['claude']
      : [...SKILL_AGENTS]
  }
  if (raw === 'claude' || raw === 'codex')
    return [raw]
  throw new UnlighthouseError({
    code: ErrorCodes.INPUT_INVALID,
    message: `Invalid --client "${String(raw)}". Expected claude, codex, or all.`,
  })
}

export interface CreateSkillSubcommandOptions {
  agentMode?: boolean
  env?: NodeJS.ProcessEnv
  homeDirectory?: string
  sourceDirectory?: string
  onOutput?: (text: string) => void
  onError?: (err: unknown) => never | void
}

/** Local CLI subcommand for installing and inspecting the bundled Agent Skill. */
export function createSkillSubcommand(options: CreateSkillSubcommandOptions = {}): CommandDef {
  const agentMode = options.agentMode ?? false
  const env = options.env ?? process.env
  const homeDirectory = options.homeDirectory ?? homedir()
  const writeOut = options.onOutput ?? (text => process.stdout.write(text))
  const handleError = options.onError ?? ((err: unknown): never => {
    emitError(err, agentMode, env)
    process.exit(exitCodeForError(err))
  })

  const sharedArgs = {
    client: {
      type: 'string' as const,
      description: 'Target agent client: claude, codex, or all (default: all).',
    },
    target: {
      type: 'string' as const,
      description: 'Custom parent skills directory (installs into <target>/unlighthouse).',
    },
    agent: {
      type: 'boolean' as const,
      description: 'Emit machine-readable NDJSON output.',
      negativeDescription: 'Emit human-readable output even when stdout is not a TTY.',
    },
  }

  return defineCommand({
    meta: {
      name: 'skill',
      description: 'Install or inspect the bundled Unlighthouse Agent Skill.',
    },
    subCommands: {
      install: defineCommand({
        meta: {
          name: 'install',
          description: 'Install the packaged Unlighthouse skill for Claude Code and Codex.',
        },
        args: sharedArgs,
        async run({ args }) {
          try {
            const target = typeof args.target === 'string' && args.target.trim()
              ? path.resolve(args.target)
              : undefined
            const clients = parseSkillClients(args.client, target)
            const results: SkillInstallation[] = []
            for (const client of clients) {
              const res = await installSkill({
                agent: client,
                homeDirectory,
                target,
                sourceDirectory: options.sourceDirectory,
              })
              if (res._tag === 'Err') {
                throw new UnlighthouseError({
                  code: ErrorCodes.INTERNAL,
                  message: res.message,
                })
              }
              results.push(res.installation)
            }
            if (agentMode) {
              if (options.onOutput)
                writeOut(`${JSON.stringify({ skill: SKILL_NAME, installed: results })}\n`)
              else
                writeNdjson({ skill: SKILL_NAME, installed: results })
              return
            }
            for (const item of results) {
              const label = target
                ? 'target'
                : item.agent
              writeOut(`Installed ${SKILL_NAME} skill (${label}): ${item.destination}\n`)
            }
          }
          catch (err) {
            handleError(err)
          }
        },
      }),
      inspect: defineCommand({
        meta: {
          name: 'inspect',
          description: 'Check whether installed Unlighthouse skills match this package version.',
        },
        args: sharedArgs,
        async run({ args }) {
          try {
            const target = typeof args.target === 'string' && args.target.trim()
              ? path.resolve(args.target)
              : undefined
            const clients = parseSkillClients(args.client, target)
            const states: SkillInstallationState[] = []
            for (const client of clients) {
              states.push(await inspectSkillInstallation({
                agent: client,
                homeDirectory,
                target,
                sourceDirectory: options.sourceDirectory,
              }))
            }
            if (agentMode) {
              if (options.onOutput)
                writeOut(`${JSON.stringify({ skill: SKILL_NAME, installations: states })}\n`)
              else
                writeNdjson({ skill: SKILL_NAME, installations: states })
              return
            }
            for (const item of states) {
              const label = target
                ? 'target'
                : item.agent
              writeOut(`${label}: ${item.state} (${item.destination})\n`)
            }
          }
          catch (err) {
            handleError(err)
          }
        },
      }),
    },
  })
}
