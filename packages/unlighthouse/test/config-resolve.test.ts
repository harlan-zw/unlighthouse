import type { UserConfig } from '@unlighthouse/contracts'
import type { Pack } from '@unlighthouse/contracts/packs'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { isUnlighthouseError } from '@unlighthouse/contracts/errors'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { pickOptions } from '../src/cli/util'
import { resolveConfig } from '../src/config/resolve'

function freshCwd(): string {
  return mkdtempSync(join(tmpdir(), 'unlighthouse-cfg-'))
}

const CI_ENVS = [
  'CI',
  'GITHUB_ACTIONS',
  'GITLAB_CI',
  'CIRCLECI',
  'TRAVIS',
  'BUILDKITE',
  'DRONE',
  'BITBUCKET_BUILD_NUMBER',
  'JENKINS_URL',
  'TEAMCITY_VERSION',
  'APPVEYOR',
]

describe('resolveConfig', () => {
  it('preserves the riplh browser budget and a strict script match', async () => {
    const auditor = { name: 'riplh', maxBrowserRunsPerOrigin: 1, scriptDiffThreshold: 0 } as const
    const { config } = await resolveConfig({
      cwd: freshCwd(),
      overrides: { auditor },
    })
    expect(config.auditor).toMatchObject(auditor)
  })

  it.each([
    { maxBrowserRunsPerOrigin: 0 },
    { maxBrowserRunsPerOrigin: 1.5 },
    { scriptDiffThreshold: -0.1 },
    { scriptDiffThreshold: 1.1 },
  ])('rejects invalid riplh reuse settings %j', async (settings) => {
    const auditor = { name: 'riplh', ...settings } as const
    await expect(resolveConfig({
      cwd: freshCwd(),
      overrides: { auditor },
    }))
      .rejects
      .toMatchObject({ code: 'CONFIG_INVALID' })
  })

  it('preserves explicit expanded CSV columns through config parsing', async () => {
    const columns = {
      performance: [
        { key: 'report.audits.first-contentful-paint', label: 'Custom FCP' },
      ],
    }
    const { config } = await resolveConfig({
      cwd: freshCwd(),
      overrides: {
        ci: {
          reporterConfig: { columns },
        },
      },
    })
    expect(config.ci?.reporterConfig?.columns).toEqual(columns)
  })
  it('keeps a urls provider from the config file until --urls replaces it', async () => {
    const cwd = freshCwd()
    writeFileSync(join(cwd, 'unlighthouse.config.mjs'), `export default { site: 'https://example.com', urls: () => ['/a'] }`)

    const { config } = await resolveConfig({
      cwd,
      configFile: 'unlighthouse.config',
      overrides: pickOptions({} as Parameters<typeof pickOptions>[0], {}),
    })
    expect(typeof config.urls).toBe('function')

    const { config: overridden } = await resolveConfig({
      cwd,
      configFile: 'unlighthouse.config',
      overrides: pickOptions({ urls: '/b' } as Parameters<typeof pickOptions>[0], {}),
    })
    expect(overridden.urls).toEqual(['/b'])
  })

  it('rejects legacy hooks instead of silently discarding callbacks', async () => {
    await expect(resolveConfig({
      cwd: freshCwd(),
      overrides: {
        hooks: {
          'resolved-config': () => {},
        },
      },
    }))
      .rejects
      .toMatchObject({
        code: 'CONFIG_INVALID',
        message: expect.stringContaining('host.hooks'),
      })
  })
  it('preserves an explicit custom throttling profile', async () => {
    const { config } = await resolveConfig({
      cwd: freshCwd(),
      env: {},
      overrides: {
        site: 'https://example.com',
        scanner: { throttle: true },
        lighthouseOptions: {
          throttling: { cpuSlowdownMultiplier: 2 },
        },
      },
    })
    expect(config.scanner?.throttle).toBe(true)
    expect(config.lighthouseOptions?.throttling).toEqual({ cpuSlowdownMultiplier: 2 })
  })
  it.each(['mobile', 'desktop'] as const)('leaves the simulated %s throttling profile to the auditor', async (device) => {
    const { config } = await resolveConfig({
      cwd: freshCwd(),
      env: {},
      overrides: {
        site: 'https://example.com',
        scanner: { device },
      },
    })
    expect(config.lighthouseOptions?.throttlingMethod).toBe('simulate')
    expect(config.lighthouseOptions?.throttling).toBeUndefined()
  })
  it.each(['http://localhost:3000', 'http://127.0.0.1:3000', 'http://[::1]:3000'])('honors explicit throttling for %s', async (site) => {
    const { config } = await resolveConfig({
      cwd: freshCwd(),
      env: {},
      overrides: {
        site,
        scanner: { throttle: true },
      },
    })
    expect(config.lighthouseOptions?.throttlingMethod).toBe('simulate')
  })

  it('does not treat a remote hostname containing localhost as local', async () => {
    const { config } = await resolveConfig({
      cwd: freshCwd(),
      env: {},
      overrides: { site: 'https://localhost.example.com' },
    })
    expect(config.lighthouseOptions?.throttlingMethod).toBe('simulate')
  })

  beforeEach(() => {
    // CI detection in test env would skew throttle assertions — clear them first.
    for (const k of CI_ENVS)
      vi.stubEnv(k, '')
  })
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('replaces configured URL lists with explicit overrides', async () => {
    const cwd = freshCwd()
    writeFileSync(join(cwd, 'unlighthouse.config.mjs'), `export default {
      site: 'https://example.com',
      urls: ['/', '/about'],
      scanner: { sitemap: ['/a.xml'], include: ['/docs'], exclude: ['/admin'] },
    }`)
    const resolveWith = async (overrides: UserConfig) => (await resolveConfig({
      cwd,
      configFile: 'unlighthouse.config',
      overrides,
    })).config

    expect(await resolveWith({
      urls: ['/checkout'],
      scanner: {
        sitemap: ['/b.xml'],
        include: ['/blog'],
        exclude: ['/api'],
      },
    })).toMatchObject({
      urls: ['/checkout'],
      scanner: {
        sitemap: ['/b.xml'],
        include: ['/blog'],
        exclude: ['/api', '/cdn-cgi/*'],
      },
    })
    expect(await resolveWith({
      urls: [],
      scanner: {},
    })).toMatchObject({
      urls: ['/', '/about'],
      scanner: {
        sitemap: ['/a.xml'],
        include: ['/docs'],
        exclude: ['/admin', '/cdn-cgi/*'],
      },
    })
  })

  it('empty overrides + temp cwd → returns validated defaultConfig', async () => {
    const cwd = freshCwd()
    const { config } = await resolveConfig({ cwd })
    expect(config).toBeDefined()
    // routerPrefix normalised to '/'
    expect(config.routerPrefix).toBe('/')
    // chrome defaults applied
    expect(config.chrome).toBeDefined()
    expect(config.lighthouseOptions?.onlyCategories).toBeUndefined()
  })

  it('site = "example.com" → normalised to https://example.com', async () => {
    const cwd = freshCwd()
    const { config } = await resolveConfig({
      cwd,
      overrides: { site: 'example.com' },
    })
    expect(config.site).toBe('https://example.com')
  })

  it('cI=true env → throttle off', async () => {
    vi.stubEnv('CI', 'true')
    const cwd = freshCwd()
    const { config } = await resolveConfig({
      cwd,
      overrides: { site: 'https://example.com' },
    })
    expect(config.scanner?.throttle).toBe(false)
  })

  it('d-046: `packs` in overrides is stripped before Zod validation and returned separately', async () => {
    const cwd = freshCwd()
    const fakePack: Pack = {
      name: 'custom',
      description: 'A fixture custom pack.',
      version: '1.0.0',
      reportSchema: z.object({}),
      reconciler: async () => ({}),
      ui: { tab: 'Custom' },
    }
    const { config, packs } = await resolveConfig({
      cwd,
      overrides: {
        site: 'https://example.com',
        packs: [fakePack],
      } as UserConfig,
    })
    // Surfaced separately for the host to merge into the pack registry.
    expect(packs).toEqual([fakePack])
    // Not on the validated config — it's code, not part of the JSON-shaped
    // UnlighthouseConfig schema (D-011).
    expect((config as Record<string, unknown>).packs).toBeUndefined()
  })

  it('invalid site (non-string) throws UnlighthouseError(CONFIG_INVALID)', async () => {
    const cwd = freshCwd()
    try {
      await resolveConfig({
        cwd,
        // intentionally invalid — site must be string|Url per UnlighthouseConfig schema
        overrides: { site: 123 as unknown as string },
      })
      throw new Error('should have thrown')
    }
    catch (err) {
      expect(isUnlighthouseError(err)).toBe(true)
      if (isUnlighthouseError(err))
        expect(err.code).toBe('CONFIG_INVALID')
    }
  })
})

describe('userConfig.packs type surface (D-046)', () => {
  it('carries a fully-formed pack through the public config type', () => {
    // The regression this guards (an incomplete pack silently typechecking via
    // DeepPartial) is enforced by the `UserConfig` type itself
    // (`Omit<…, 'packs'> & { packs?: Pack[] }` in contracts/types), which keeps
    // `Pack` whole instead of deep-partialing its `reconciler`/`reportSchema`.
    const full: Pack = {
      name: 'demo',
      description: 'demo',
      version: '1.0.0',
      ui: { tab: 'Demo' },
      reportSchema: z.object({}),
      reconciler: async () => ({}),
    }
    const cfg: UserConfig = {
      packs: [full],
    }
    expect(cfg.packs).toHaveLength(1)
  })
})
