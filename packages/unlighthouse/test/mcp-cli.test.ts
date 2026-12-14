import { spawn } from 'node:child_process'
import { copyFile, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import { version } from '../package.json'
import { McpUsageError, parseMcpFlags, runMcp } from '../src/cli/mcp'

describe('mCP CLI flags', () => {
  it('parses long, short, equals, and boolean flags through citty', () => {
    expect(parseMcpFlags([
      '--site',
      'https://example.com',
      '-r',
      'reports',
      '-d',
    ])).toEqual({
      site: 'https://example.com',
      root: 'reports',
      debug: true,
    })
    expect(parseMcpFlags(['--site=https://example.com', '--root=reports'])).toEqual({
      site: 'https://example.com',
      root: 'reports',
      debug: false,
    })
  })

  it.each(['site', 'root'] as const)('rejects a missing --%s value without exiting the process', (name) => {
    expect(() => parseMcpFlags([`--${name}`])).toThrow(McpUsageError)
    expect(() => parseMcpFlags([`--${name}=`])).toThrow(`missing value for --${name}`)
  })

  it('handles --help and --version cleanly without starting stdio', async () => {
    const stdout = vi.spyOn(process, 'stdout', 'get').mockReturnValue(process.stdout)
    const chunks: string[] = []
    const writeSpy = vi.spyOn(process.stdout, 'write').mockImplementation(((chunk: unknown) => {
      chunks.push(String(chunk))
      return true
    }) as never)
    try {
      await runMcp(['--help'])
      expect(chunks.join('')).toContain('unlighthouse-mcp')
      expect(chunks.join('')).toContain('--site')

      chunks.length = 0
      await runMcp(['--version'])
      expect(chunks.join('').trim()).toBe(version)
    }
    finally {
      writeSpy.mockRestore()
      stdout.mockRestore()
    }
  })

  it('invokes runMcp when executed via a .bin symlink without a .mjs suffix', async () => {
    const root = await mkdtemp(join(tmpdir(), 'unlighthouse-mcp-bin-'))
    const pkgDir = join(root, 'pkg')
    const binDir = join(root, '.bin')
    const sourceBin = fileURLToPath(new URL('../bin/unlighthouse-mcp.mjs', import.meta.url))
    await mkdir(join(pkgDir, 'bin'), { recursive: true })
    await mkdir(join(pkgDir, 'dist', 'cli'), { recursive: true })
    await mkdir(binDir, { recursive: true })
    await copyFile(sourceBin, join(pkgDir, 'bin', 'unlighthouse-mcp.mjs'))
    await writeFile(join(pkgDir, 'dist', 'cli', 'mcp.mjs'), [
      'export async function runMcp(argv = process.argv.slice(2)) {',
      '  if (argv.includes("--bad")) {',
      '    const err = new Error("missing value for --site")',
      '    err.exitCode = 2',
      '    throw err',
      '  }',
      '  process.stdout.write("ran-mcp:" + argv.join(",") + "\\n")',
      '}',
    ].join('\n'))
    const linkPath = join(binDir, 'unlighthouse-mcp')
    await symlink(join(pkgDir, 'bin', 'unlighthouse-mcp.mjs'), linkPath)

    const runBin = (args: string[]) => new Promise<{ code: number | null, stdout: string, stderr: string }>((resolve, reject) => {
      const child = spawn(process.execPath, [linkPath, ...args], {
        stdio: ['ignore', 'pipe', 'pipe'],
      })
      let stdout = ''
      let stderr = ''
      child.stdout.on('data', chunk => stdout += String(chunk))
      child.stderr.on('data', chunk => stderr += String(chunk))
      child.once('error', reject)
      child.once('close', code => resolve({ code, stdout, stderr }))
    })

    try {
      const ok = await runBin(['--version'])
      expect(ok.code).toBe(0)
      expect(ok.stdout.trim()).toBe('ran-mcp:--version')
      expect(ok.stderr).toBe('')

      const bad = await runBin(['--bad'])
      expect(bad.code).toBe(2)
      expect(bad.stdout).toBe('')
      expect(bad.stderr).toContain('[unlighthouse-mcp] missing value for --site')
    }
    finally {
      await rm(root, { recursive: true, force: true })
    }
  })
})
