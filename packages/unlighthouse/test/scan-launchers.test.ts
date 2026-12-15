import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const root = mkdtempSync(join(tmpdir(), 'unlighthouse launchers '))

beforeAll(() => {
  cpSync(new URL('../bin/', import.meta.url), join(root, 'bin'), { recursive: true })
  mkdirSync(join(root, 'dist/cli'), { recursive: true })
  for (const [file, entry] of [
    ['cli', 'runCli'],
    ['ci', 'runCi'],
  ]) {
    writeFileSync(join(root, 'dist/cli', `${file}.mjs`), `
      export function ${entry}() {
        console.log(JSON.stringify({
          args: process.argv.slice(2),
          flags: process.execArgv,
          pool: process.env.UV_THREADPOOL_SIZE,
          options: process.env.NODE_OPTIONS,
        }))
      }`)
  }
})

afterAll(() => rmSync(root, { recursive: true, force: true }))

describe.each(['unlighthouse', 'unlighthouse-ci'])('%s launcher', (bin) => {
  const args = [
    '--site',
    'https://example.com',
    '--root',
    'a directory',
  ]
  function run(flags: string[] = [], env: NodeJS.ProcessEnv = {}, argv = args) {
    const output = execFileSync(process.execPath, [
      ...flags,
      join(root, 'bin', `${bin}.mjs`),
      ...argv,
    ], {
      encoding: 'utf8',
      env: {
        ...process.env,
        NODE_OPTIONS: undefined,
        UV_THREADPOOL_SIZE: undefined,
        ...env,
      },
      timeout: 5000,
    })
    return JSON.parse(output)
  }

  it('leaves the thread pool at the Node default and passes all scan arguments', () => {
    const result = run()
    expect(result.args).toEqual(args)
    expect(result.pool).toBeUndefined()
    // The test worker may have a different heap limit from a plain Node process.
    const heapLimit = Number(execFileSync(process.execPath, ['-p', 'require("node:v8").getHeapStatistics().heap_size_limit'], {
      env: { ...process.env, NODE_OPTIONS: undefined },
    }))
    if (['linux', 'darwin'].includes(process.platform) && heapLimit > 2 ** 31)
      expect(result.flags).toEqual(['--max-semi-space-size=8'])
    else
      expect(result.flags).toEqual([])
  })

  it('preserves explicit thread pool and V8 settings', () => {
    const options = '--max-semi-space-size=16'
    expect(run([], { UV_THREADPOOL_SIZE: '9', NODE_OPTIONS: options })).toMatchObject({
      args,
      pool: '9',
      flags: [],
      options,
    })
    expect(run([options]).flags).toEqual([options])
    expect(run([], { UV_THREADPOOL_SIZE: '7' }).pool).toBe('7')
  })

  it.each([
    ['--help'],
    ['--urls', '/pricing'],
    ['--urls=/pricing'],
  ])('does not restart for %s', (...argv) => {
    expect(run([], {}, argv).flags).toEqual([])
  })

  it.runIf(bin === 'unlighthouse')('leaves non-scan commands alone', () => {
    expect(run([], {}, ['query', 'sql']).flags).toEqual([])
  })
})
