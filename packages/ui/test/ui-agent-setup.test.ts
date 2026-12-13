import { describe, expect, it } from 'vitest'
import {
  agentSkill,
  buildAgentPrompt,
  buildClaudeCommand,
  buildMcpConfig,
  isRemoteDashboardHost,
  parseAgentSetup,
  resolveDefaultAgentSite,
} from '../app/features/agents/setup'

describe('agent setup', () => {
  it('waits for a project root', () => {
    expect(parseAgentSetup({ root: ' ', site: '' })).toEqual({ _tag: 'Incomplete' })
  })

  it.each(['./project', '~/project', 'C:project'])('rejects a relative root: %s', (root) => {
    expect(parseAgentSetup({ root, site: '' })).toEqual({ _tag: 'InvalidRoot' })
  })

  it.each(['/srv/project', 'C:\\Users\\someone\\project', '\\\\server\\share'])('accepts an absolute root: %s', (root) => {
    expect(parseAgentSetup({ root, site: '' })).toEqual({
      _tag: 'Ready',
      setup: { root },
    })
  })

  it.each([
    'example.com',
    'ftp://example.com',
    'https://',
    'javascript:alert(1)',
  ])('rejects an invalid scan URL: %s', (site) => {
    expect(parseAgentSetup({ root: '/srv/project', site })).toEqual({ _tag: 'InvalidSite' })
  })

  it('retains a local site port and trims pasted input', () => {
    expect(parseAgentSetup({ root: ' /srv/project ', site: ' http://localhost:3000 ' })).toEqual({
      _tag: 'Ready',
      setup: { root: '/srv/project', site: 'http://localhost:3000' },
    })
  })

  it('quotes Windows paths for PowerShell', () => {
    expect(buildClaudeCommand({ root: 'C:\\Users\\A\'s project' })).toBe(
      'claude mcp add unlighthouse -- unlighthouse-mcp \'--root\' \'C:\\Users\\A\'\'s project\'',
    )
  })

  it('keeps paths and the chosen site in a usable MCP client config', () => {
    const result = JSON.parse(buildMcpConfig({ root: 'C:\\Users\\A\'s project', site: 'http://localhost:3000' }))
    expect(result.mcpServers.unlighthouse).toEqual({
      command: 'unlighthouse-mcp',
      args: [
        '--root',
        'C:\\Users\\A\'s project',
        '--site',
        'http://localhost:3000',
      ],
    })
  })

  it('prefills site from query, single registered site, or health fallback', () => {
    expect(resolveDefaultAgentSite({
      querySite: 'https://query.test',
      sites: [
        { url: 'https://one.test' },
      ],
      healthSite: 'https://health.test',
    })).toBe('https://query.test')

    expect(resolveDefaultAgentSite({
      sites: [
        { url: 'https://one.test' },
      ],
      healthSite: 'https://health.test',
    })).toBe('https://one.test')

    expect(resolveDefaultAgentSite({
      sites: [
        { url: 'https://one.test' },
        { url: 'https://two.test' },
      ],
      healthSite: 'https://health.test',
    })).toBe('https://health.test')
  })

  it('detects remote dashboard hosts for root prompt guidance', () => {
    expect(isRemoteDashboardHost('localhost', 'http://localhost:5678/api')).toBe(false)
    expect(isRemoteDashboardHost('127.0.0.1', 'http://127.0.0.1:5678/api')).toBe(false)
    expect(isRemoteDashboardHost('dash.example.com', 'http://localhost:5678/api')).toBe(true)
    expect(isRemoteDashboardHost('localhost', 'https://api.example.com/api')).toBe(true)
  })

  it('refers to audit checks while preserving exact MCP tool identifiers', () => {
    const prompt = buildAgentPrompt({ root: '/srv/project', site: 'https://example.com' })

    expect(agentSkill).toContain('audit checks')
    expect(agentSkill).not.toContain('audit packs')
    expect(agentSkill).toContain('pack_list')
    expect(agentSkill).toContain('pack_run')

    expect(prompt).toContain('audit check')
    expect(prompt).not.toContain('audit pack')
    expect(prompt).toContain('pack_list')
  })
})
