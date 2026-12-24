import { spawn } from 'node:child_process'
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  buildChildEnv,
  buildCliArgs,
  buildNpxArgs,
  buildPrCommentRequest,
  comparisonHasRegressions,
  extractPrNumber,
  parseBooleanInput,
  validateUnlighthouseVersion,
} from '../src/index'

describe('comparisonHasRegressions', () => {
  const clean = '## Unlighthouse comparison\n\n**Improvements detected**\n\n- **Improved**: 1\n- **Regressed**: 0\n- **Unchanged**: 0\n'
  const failed = '## Unlighthouse comparison\n\n**Regressions detected**\n\n- **Improved**: 0\n- **Regressed**: 12\n- **Unchanged**: 0\n'

  it('reports a positive regression count', () => {
    expect(comparisonHasRegressions(failed)).toBe(true)
  })

  it('requires a valid count even when the heading indicates a regression', () => {
    expect(comparisonHasRegressions(failed.replace('12', '12x'))).toBe(false)
  })

  it('ignores comparison text in route data after a clean summary', () => {
    expect(comparisonHasRegressions(`${clean}\n| /route\n${failed} |\n`)).toBe(false)
  })
})

describe('parseBooleanInput', () => {
  it('treats `false`, `0`, `no`, empty as false; everything else truthy', () => {
    expect(parseBooleanInput('true', false)).toBe(true)
    expect(parseBooleanInput('TRUE', false)).toBe(true)
    expect(parseBooleanInput('1', false)).toBe(true)
    expect(parseBooleanInput('false', true)).toBe(false)
    expect(parseBooleanInput('0', true)).toBe(false)
    expect(parseBooleanInput('no', true)).toBe(false)
    expect(parseBooleanInput('', true)).toBe(true) // empty falls back
    expect(parseBooleanInput(undefined, false)).toBe(false)
  })
})

describe('buildCliArgs', () => {
  const base = {
    site: 'https://example.com',
    device: 'mobile',
    unlighthouseVersion: 'latest',
    buildStatic: false,
    compareWith: '',
    commentOnPr: false,
    workingDirectory: '.',
  }

  it('always emits `--site` and `--no-open`', () => {
    expect(buildCliArgs(base, null)).toEqual([
      '--site',
      'https://example.com',
      '--no-open',
      '--device',
      'mobile',
    ])
  })

  it('forwards a comma-separated device matrix verbatim', () => {
    const args = buildCliArgs({ ...base, device: 'mobile,desktop' }, null)
    expect(args).toContain('--device')
    expect(args[args.indexOf('--device') + 1]).toBe('mobile,desktop')
  })

  it('adds the v0 `--desktop` flag for a desktop scan only', () => {
    expect(buildCliArgs({ ...base, device: ' desktop ' }, null)).toEqual([
      '--site',
      'https://example.com',
      '--no-open',
      '--device',
      'desktop',
      '--desktop',
    ])
    expect(buildCliArgs(base, null)).not.toContain('--desktop')
    expect(buildCliArgs({ ...base, device: 'mobile,desktop' }, null)).not.toContain('--desktop')
  })

  it('appends `--compare` + `--compare-output` only when `compareWith` is set', () => {
    const withCompare = buildCliArgs({ ...base, compareWith: 'latest' }, '/tmp/x.md')
    expect(withCompare).toContain('--compare')
    expect(withCompare[withCompare.indexOf('--compare') + 1]).toBe('latest')
    expect(withCompare).toContain('--compare-output')
    expect(withCompare[withCompare.indexOf('--compare-output') + 1]).toBe('/tmp/x.md')

    const noCompare = buildCliArgs(base, '/tmp/x.md')
    expect(noCompare).not.toContain('--compare')
    expect(noCompare).not.toContain('--compare-output')
  })

  it('forwards `--budget` and `--build-static`', () => {
    const args = buildCliArgs({ ...base, budget: '85', buildStatic: true }, null)
    expect(args).toContain('--budget')
    expect(args[args.indexOf('--budget') + 1]).toBe('85')
    expect(args).toContain('--build-static')
  })
})

describe('buildNpxArgs', () => {
  it('runs unlighthouse-ci from the requested package version', () => {
    expect(buildNpxArgs('0.17.7', ['--site', 'https://example.com'])).toEqual([
      '--yes',
      '--package',
      'unlighthouse@0.17.7',
      'unlighthouse-ci',
      '--site',
      'https://example.com',
    ])
  })

  it('defaults to latest when the version input is empty', () => {
    expect(buildNpxArgs('', [])).toEqual([
      '--yes',
      '--package',
      'unlighthouse@latest',
      'unlighthouse-ci',
    ])
  })

  it('accepts valid semver versions and dist-tags', () => {
    const validVersions = [
      'latest',
      'beta',
      'next',
      'rc',
      'v1-beta',
      '1.2.3',
      '1.2.3-beta.6',
      '0.17.7-rc.1+build.4',
    ]
    for (const valid of validVersions) {
      expect(validateUnlighthouseVersion(valid)).toBe(valid)
      expect(buildNpxArgs(valid, [])[2]).toBe(`unlighthouse@${valid}`)
    }
  })

  it('rejects URLs, paths, aliases, flags, and shell or package-spec injection', () => {
    const invalid = [
      'https://evil.example/pkg.tgz',
      'http://evil.example/pkg.tgz',
      'git+https://github.com/evil/repo.git',
      'file:./evil',
      'file:///tmp/evil',
      '../evil',
      './evil',
      '/tmp/evil',
      'npm:evil-pkg@1.0.0',
      'github:evil/repo',
      'evil/repo',
      '--package=evil',
      '-c',
      'latest; rm -rf /',
      '1.0.0 $(whoami)',
      '1.0.0@evil',
      '1.0.0\nevil',
      '1.2',
      '^1.2.3',
    ]
    for (const bad of invalid) {
      expect(() => validateUnlighthouseVersion(bad), bad).toThrow(/Invalid unlighthouse-version/)
      expect(() => buildNpxArgs(bad, []), bad).toThrow(/Invalid unlighthouse-version/)
    }
  })
})

describe('buildChildEnv', () => {
  it('omits GITHUB_TOKEN and GitHub token input variants while preserving normal env vars', () => {
    const env = buildChildEnv({
      'PATH': '/usr/bin',
      'NODE_ENV': 'test',
      'GITHUB_TOKEN': 'ghs_secret_write_token',
      'github_token': 'ghs_lower_token',
      'INPUT_GITHUB-TOKEN': 'ghs_input_dash_token',
      'INPUT_GITHUB_TOKEN': 'ghs_input_underscore_token',
      'input_github-token': 'ghs_input_lower_token',
      'UNLIGHTHOUSE_SITE': 'https://example.com',
    })
    expect(env).toEqual({
      PATH: '/usr/bin',
      NODE_ENV: 'test',
      UNLIGHTHOUSE_SITE: 'https://example.com',
    })
  })
})

describe('main.ts child process isolation', () => {
  const mainPath = resolve(fileURLToPath(new URL('../src/main.ts', import.meta.url)))

  it.skipIf(process.platform === 'win32')('strips GITHUB_TOKEN from spawned unlighthouse-ci child process', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'unlighthouse-action-env-'))
    const binDir = join(dir, 'bin')
    const dumpFile = join(dir, 'child-env.json')
    const fakeNpx = join(binDir, 'npx')
    try {
      await writeFile(join(dir, 'placeholder'), '')
      const { mkdir } = await import('node:fs/promises')
      await mkdir(binDir, { recursive: true })
      await writeFile(fakeNpx, [
        '#!/usr/bin/env node',
        'const fs = require("node:fs")',
        `fs.writeFileSync(${JSON.stringify(dumpFile)}, JSON.stringify({ argv: process.argv.slice(2), env: process.env }))`,
      ].join('\n'))
      await chmod(fakeNpx, 0o755)

      const exitCode = await new Promise<number>((resolveExit, reject) => {
        const child = spawn(process.execPath, [mainPath], {
          cwd: dir,
          env: {
            ...process.env,
            'PATH': `${binDir}:${process.env.PATH ?? ''}`,
            'UNLIGHTHOUSE_SITE': 'https://example.com',
            'UNLIGHTHOUSE_VERSION': '1.2.3-beta.6',
            'UNLIGHTHOUSE_COMMENT_ON_PR': 'false',
            'GITHUB_TOKEN': 'ghs_must_not_leak',
            'INPUT_GITHUB-TOKEN': 'ghs_must_not_leak_dash',
            'INPUT_GITHUB_TOKEN': 'ghs_must_not_leak_underscore',
          },
          stdio: 'pipe',
        })
        child.on('error', reject)
        child.on('exit', code => resolveExit(code ?? 1))
      })

      expect(exitCode).toBe(0)
      const dumped = JSON.parse(await readFile(dumpFile, 'utf8')) as { argv: string[], env: Record<string, string> }
      expect(dumped.argv).toContain('unlighthouse@1.2.3-beta.6')
      expect(dumped.env.GITHUB_TOKEN).toBeUndefined()
      expect(dumped.env['INPUT_GITHUB-TOKEN']).toBeUndefined()
      expect(dumped.env.INPUT_GITHUB_TOKEN).toBeUndefined()
    }
    finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it.skipIf(process.platform === 'win32')('rejects invalid UNLIGHTHOUSE_VERSION before spawning npx', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'unlighthouse-action-ver-'))
    const binDir = join(dir, 'bin')
    const markerFile = join(dir, 'npx-ran')
    const fakeNpx = join(binDir, 'npx')
    try {
      const { mkdir } = await import('node:fs/promises')
      await mkdir(binDir, { recursive: true })
      await writeFile(fakeNpx, [
        '#!/usr/bin/env node',
        'const fs = require("node:fs")',
        `fs.writeFileSync(${JSON.stringify(markerFile)}, "ran")`,
      ].join('\n'))
      await chmod(fakeNpx, 0o755)

      let stderr = ''
      const exitCode = await new Promise<number>((resolveExit, reject) => {
        const child = spawn(process.execPath, [mainPath], {
          cwd: dir,
          env: {
            ...process.env,
            PATH: `${binDir}:${process.env.PATH ?? ''}`,
            UNLIGHTHOUSE_SITE: 'https://example.com',
            UNLIGHTHOUSE_VERSION: 'https://evil.example/pkg.tgz',
          },
          stdio: 'pipe',
        })
        child.stderr.on('data', chunk => stderr += String(chunk))
        child.on('error', reject)
        child.on('exit', code => resolveExit(code ?? 1))
      })

      expect(exitCode).toBe(1)
      expect(stderr).toMatch(/Invalid unlighthouse-version/)
      await expect(readFile(markerFile)).rejects.toMatchObject({ code: 'ENOENT' })
    }
    finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})

describe('buildPrCommentRequest', () => {
  it('targets the issues/<n>/comments endpoint and uses Bearer auth', () => {
    const req = buildPrCommentRequest({
      repository: 'harlan-zw/unlighthouse',
      prNumber: 365,
      body: '## hi',
      token: 't0k3n',
    })
    expect(req.url).toBe('https://api.github.com/repos/harlan-zw/unlighthouse/issues/365/comments')
    expect(req.init.method).toBe('POST')
    expect(req.init.headers.authorization).toBe('Bearer t0k3n')
    expect(req.init.headers['x-github-api-version']).toBe('2022-11-28')
    expect(JSON.parse(req.init.body)).toEqual({ body: '## hi' })
  })
})

describe('extractPrNumber', () => {
  it('reads `pull_request.number` for the `pull_request` event', () => {
    expect(extractPrNumber('pull_request', {
      pull_request: { number: 7 },
    })).toBe(7)
    expect(extractPrNumber('pull_request_target', {
      pull_request: { number: 9 },
    })).toBe(9)
  })

  it('falls back to top-level `number` when `pull_request` is absent', () => {
    expect(extractPrNumber('pull_request', { number: 12 })).toBe(12)
  })

  it('returns null for non-PR events or malformed payloads', () => {
    expect(extractPrNumber('push', {
      pull_request: { number: 1 },
    })).toBeNull()
    expect(extractPrNumber('pull_request', null)).toBeNull()
    expect(extractPrNumber(undefined, {
      pull_request: { number: 1 },
    })).toBeNull()
  })
})
