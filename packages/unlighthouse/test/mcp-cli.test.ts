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
})
