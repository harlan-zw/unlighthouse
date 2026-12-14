import { afterEach, describe, expect, it, vi } from 'vitest'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('public executable entrypoints', () => {
  it('imports the CLI entrypoint without parsing arguments or running it', async () => {
    const exit = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never)
    const cli = await import('../src/cli/cli')

    expect(cli.createCliCommand).toBeTypeOf('function')
    expect(cli.runCli).toBeTypeOf('function')
    expect(exit).not.toHaveBeenCalled()
  })

  it('imports the CI entrypoint without parsing arguments or running it', async () => {
    const exit = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never)
    const ci = await import('../src/cli/ci')

    expect(ci.createCiCli).toBeTypeOf('function')
    expect(ci.runCi).toBeTypeOf('function')
    expect(exit).not.toHaveBeenCalled()
  })

  it('imports the MCP entrypoint without auto-running even when argv[1] ends with unlighthouse-mcp.mjs', async () => {
    const previousArgv = [...process.argv]
    const exit = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never)
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true)
    process.argv = [process.execPath, '/tmp/bin/unlighthouse-mcp.mjs', '--site']
    vi.resetModules()
    try {
      const mcp = await import('../src/cli/mcp')
      await new Promise(resolve => setTimeout(resolve, 20))

      expect(mcp.runMcp).toBeTypeOf('function')
      expect(exit).not.toHaveBeenCalled()
      expect(stderr).not.toHaveBeenCalled()
    }
    finally {
      process.argv = previousArgv
    }
  })
})
