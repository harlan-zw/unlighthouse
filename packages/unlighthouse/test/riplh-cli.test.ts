import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { Browser, computeExecutablePath, detectBrowserPlatform } from '@puppeteer/browsers'
import { PUPPETEER_REVISIONS } from 'puppeteer-core/internal/revisions.js'
import { describe, expect, it, vi } from 'vitest'
import { resolveAuditor } from '../src/auditor'
import { createCiCli } from '../src/cli/ci'
import { parseRootArgs } from '../src/cli/createCli'
import { parseAuditorOverride, pickOptions } from '../src/cli/util'
import { resolveConfig } from '../src/config/resolve'
import { resolveChromeExecutablePath } from '../src/lighthouse-download'

describe('riplh default auditor and CLI flags', () => {
  it('defaults resolveAuditor to riplh when config.auditor is omitted', () => {
    const auditor = resolveAuditor({
      config: { site: 'https://example.test' },
    })
    expect(auditor.capabilities.categories).toContain('agentic-browsing')
    expect(auditor.capabilities.reliablePerfScores).toBe(true)
    expect(typeof auditor.close).toBe('function')
  })

  it('supports explicit riplh static layer and local Lighthouse drill-down', () => {
    const staticAuditor = resolveAuditor({
      config: {
        site: 'https://example.test',
        auditor: { name: 'riplh', layer: 'static' },
      },
    })
    expect(staticAuditor.capabilities.reliablePerfScores).toBe(false)
    expect(staticAuditor.capabilities.supportsThrottling).toBe(false)

    const localAuditor = resolveAuditor({
      config: {
        site: 'https://example.test',
        auditor: { name: 'local' },
      },
    })
    expect(localAuditor.capabilities.reliablePerfScores).toBe(true)
    expect(localAuditor.capabilities.supportsThrottling).toBe(true)
  })

  it.each([
    { name: 'riplh', warnings: 1 },
    { name: 'local', warnings: 0 },
  ] as const)('warns $warnings time(s) about Lighthouse plugins with the $name auditor', ({ name, warnings }) => {
    const warn = vi.fn()
    const logger: { warn: typeof warn, withTag: () => unknown } = { warn, withTag: () => logger }
    resolveAuditor({
      config: {
        site: 'https://example.test',
        auditor: { name },
        lighthouseOptions: { plugins: ['lighthouse-plugin-example'] },
      },
      logger: logger as never,
    })
    expect(warn).toHaveBeenCalledTimes(warnings)
  })

  it('parses --auditor and --layer in root CLI and CI CLI', () => {
    const rootOpts = parseRootArgs([
      '--site',
      'https://example.test',
      '--layer',
      'static',
    ])
    expect(rootOpts.layer).toBe('static')
    expect(pickOptions(rootOpts).auditor).toEqual({ name: 'riplh', layer: 'static' })

    const localOpts = parseRootArgs([
      '--site',
      'https://example.test',
      '--auditor',
      'local',
    ])
    expect(pickOptions(localOpts).auditor).toEqual({ name: 'local' })

    const ciParsed = createCiCli().parse([
      'node',
      'unlighthouse-ci',
      '--site',
      'https://example.test',
      '--auditor',
      'riplh',
      '--layer',
      'browser',
    ])
    expect(ciParsed.options.auditor).toBe('riplh')
    expect(ciParsed.options.layer).toBe('browser')
    expect(parseAuditorOverride(ciParsed.options.auditor, ciParsed.options.layer)).toEqual({ name: 'riplh', layer: 'browser' })
  })

  it.skipIf(process.platform === 'win32').each([0o700, 0o775])('reuses a private Chrome download after upgrading a default cache with mode %i', async (mode) => {
    const home = mkdtempSync(join(tmpdir(), 'unlighthouse-chrome-upgrade-'))
    const original = join(home, '.unlighthouse')
    const env = {
      XDG_CACHE_HOME: undefined,
      UNLIGHTHOUSE_RUNTIME_CACHE: undefined,
      CHROME_PATH: '',
      RIPLH_CHROME_PATH: '',
    }
    try {
      vi.stubEnv('HOME', home)
      expect(homedir()).toBe(home)
      const paths = [
        original,
        join(home, '.unlighthouse-runtime'),
      ].map((cacheDir) => {
        mkdirSync(cacheDir, { mode: 0o700 })
        const executable = computeExecutablePath({
          browser: Browser.CHROME,
          buildId: PUPPETEER_REVISIONS.chrome,
          cacheDir,
          platform: detectBrowserPlatform()!,
        })
        mkdirSync(dirname(executable), { recursive: true })
        writeFileSync(executable, '')
        return executable
      })
      chmodSync(original, mode)
      const { config } = await resolveConfig({
        cwd: home,
        overrides: {
          chrome: { useSystem: false },
        },
      })
      const executable = await resolveChromeExecutablePath({
        chrome: config.chrome,
        env,
        resolveRuntimePackage: specifier => specifier,
      })
      expect(executable).toBe(paths[mode === 0o700
        ? 0
        : 1])
      if (mode === 0o775) {
        const explicit = await resolveConfig({
          cwd: home,
          overrides: {
            chrome: { useSystem: false, downloadFallbackCacheDir: original },
          },
        })
        await expect(resolveChromeExecutablePath({
          chrome: explicit.config.chrome,
          env,
          resolveRuntimePackage: specifier => specifier,
        })).rejects.toThrow(original)
      }
    }
    finally {
      vi.unstubAllEnvs()
      rmSync(home, { recursive: true, force: true })
    }
  })

  it('resolves downloaded Chrome from downloadFallbackCacheDir when chrome.useSystem is false', async () => {
    const cacheDir = mkdtempSync(join(tmpdir(), 'unlighthouse-riplh-chrome-'))
    const platform = detectBrowserPlatform()
    expect(platform).toBeTruthy()
    const expectedPath = computeExecutablePath({
      browser: Browser.CHROME,
      buildId: PUPPETEER_REVISIONS.chrome,
      cacheDir,
      platform: platform!,
    })
    mkdirSync(dirname(expectedPath), { recursive: true })
    writeFileSync(expectedPath, '')

    const resolved = await resolveChromeExecutablePath({
      chrome: {
        useSystem: false,
        useDownloadFallback: true,
        downloadFallbackCacheDir: cacheDir,
      },
      env: { CHROME_PATH: '', RIPLH_CHROME_PATH: '' },
      resolveRuntimePackage: specifier => specifier,
    })
    expect(resolved).toBe(expectedPath)

    await expect(resolveChromeExecutablePath({
      chrome: {
        useSystem: false,
        useDownloadFallback: false,
        downloadFallbackCacheDir: cacheDir,
      },
      env: { CHROME_PATH: '', RIPLH_CHROME_PATH: '' },
    })).rejects.toThrow('Chrome was not found')
  })
})
