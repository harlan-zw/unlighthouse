import { describe, expect, it } from 'vitest'
import { resolveAuditor } from '../src/auditor'
import { createCiCli } from '../src/cli/ci'
import { parseRootArgs } from '../src/cli/createCli'
import { parseAuditorOverride, pickOptions } from '../src/cli/util'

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
})
