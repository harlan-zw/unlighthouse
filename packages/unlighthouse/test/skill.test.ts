import type { HandlerCtx, HandlerMap } from '@unlighthouse/core/api/handlers'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { renderUsage, runCommand } from 'citty'
import { afterEach, describe, expect, it } from 'vitest'
import { buildCli } from '../src/cli/createCli'
import {
  createSkillSubcommand,
  inspectSkillInstallation,
  installSkill,
  SKILL_NAME,
  skillDestination,
  skillSourceDirectory,
} from '../src/cli/skill'

const tempDirs: string[] = []

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

afterEach(async () => {
  while (tempDirs.length) {
    const dir = tempDirs.pop()!
    await rm(dir, { recursive: true, force: true })
  }
})

describe('bundled Agent Skill installer', () => {
  it('locates the packaged unlighthouse skill directory', async () => {
    const source = skillSourceDirectory()
    const skillMd = await readFile(path.join(source, 'SKILL.md'), 'utf8')
    expect(skillMd).toContain('name: unlighthouse')
  })

  it('installs, inspects current, detects stale edits, and replaces atomically', async () => {
    const home = await makeTempDir('unlighthouse-skill-home-')

    const initial = await inspectSkillInstallation({ agent: 'claude', homeDirectory: home })
    expect(initial).toEqual({
      state: 'not-installed',
      agent: 'claude',
      destination: skillDestination(home, 'claude'),
    })

    const installed = await installSkill({ agent: 'claude', homeDirectory: home })
    expect(installed._tag).toBe('Ok')
    if (installed._tag !== 'Ok')
      throw new Error('Expected installSkill to succeed')
    expect(installed.installation.destination).toBe(skillDestination(home, 'claude'))

    const current = await inspectSkillInstallation({ agent: 'claude', homeDirectory: home })
    expect(current.state).toBe('current')

    // Modify installed copy to simulate drift -> stale.
    const installedSkillMd = path.join(installed.installation.destination, 'SKILL.md')
    await writeFile(installedSkillMd, '# stale override\n', 'utf8')
    const stale = await inspectSkillInstallation({ agent: 'claude', homeDirectory: home })
    expect(stale.state).toBe('stale')

    // Re-install restores exact packaged content -> current.
    const updated = await installSkill({ agent: 'claude', homeDirectory: home })
    expect(updated._tag).toBe('Ok')
    const restored = await inspectSkillInstallation({ agent: 'claude', homeDirectory: home })
    expect(restored.state).toBe('current')
  })

  it('returns source_missing when packaged skill directory does not exist', async () => {
    const home = await makeTempDir('unlighthouse-skill-missing-')
    const result = await installSkill({
      agent: 'codex',
      homeDirectory: home,
      sourceDirectory: path.join(home, 'does-not-exist'),
    })
    expect(result._tag).toBe('Err')
    if (result._tag === 'Err')
      expect(result.reason).toBe('source_missing')
  })

  it('exposes skill subcommand in CLI help and runs install/inspect via citty', async () => {
    const cli = buildCli({
      version: '1.0.0',
      argv: ['--help'],
      runRoot: async () => {},
      projection: {
        handlers: {} as HandlerMap,
        createCtx: () => ({} as HandlerCtx),
        emit: () => {},
      },
    })
    const usage = await renderUsage(cli)
    expect(usage).toContain('skill')

    const home = await makeTempDir('unlighthouse-skill-cli-')
    const lines: string[] = []
    const cmd = createSkillSubcommand({
      agentMode: true,
      homeDirectory: home,
      onOutput: text => lines.push(text),
      onError: (err) => {
        throw err
      },
    })
    const subCommands = (cmd as { subCommands: Record<string, typeof cmd> }).subCommands
    await runCommand(subCommands.install!, {
      rawArgs: ['--client', 'all'],
    })
    const installPayload = JSON.parse(lines.at(-1)!) as {
      skill: string
      installed: Array<{ agent: string, destination: string }>
    }
    expect(installPayload.skill).toBe(SKILL_NAME)
    expect(installPayload.installed.map(i => i.agent)).toEqual(['claude', 'codex'])

    await runCommand(subCommands.inspect!, {
      rawArgs: ['--client', 'codex'],
    })
    const inspectPayload = JSON.parse(lines.at(-1)!) as {
      installations: Array<{ agent: string, state: string }>
    }
    expect(inspectPayload.installations).toEqual([
      expect.objectContaining({ agent: 'codex', state: 'current' }),
    ])
  })

  it('does not fall through to root dashboard after running skill subcommand', async () => {
    const target = await makeTempDir('unlighthouse-skill-target-')
    let rootCalled = false
    const cli = buildCli({
      version: '1.0.0',
      argv: ['skill', 'install', '--target', target],
      runRoot: async () => {
        rootCalled = true
      },
      projection: {
        handlers: {} as HandlerMap,
        createCtx: () => ({} as HandlerCtx),
        emit: () => {},
      },
    })
    await runCommand(cli, {
      rawArgs: ['skill', 'install', '--target', target],
    })
    expect(rootCalled).toBe(false)
    const state = await inspectSkillInstallation({ agent: 'claude', homeDirectory: target, target })
    expect(state.state).toBe('current')
  })

  it('rejects invalid --client values with INPUT_INVALID', async () => {
    const home = await makeTempDir('unlighthouse-skill-invalid-')
    let caught: unknown
    const cmd = createSkillSubcommand({
      homeDirectory: home,
      onOutput: () => {},
      onError: (err) => {
        caught = err
      },
    })
    const subCommands = (cmd as { subCommands: Record<string, typeof cmd> }).subCommands
    await runCommand(subCommands.inspect!, {
      rawArgs: ['--client', 'invalid'],
    })
    expect(caught).toBeInstanceOf(Error)
    expect((caught as Error).message).toContain('Invalid --client')
  })
})
