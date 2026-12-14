import { describe, expect, it } from 'vitest'
import { findVulnerabilities, versionLessThan } from '../src/report/vulnerabilities'

describe('vulnerabilities', () => {
  it('matches library names with or without a .js suffix', () => {
    const momentNoSuffix = findVulnerabilities([
      { name: 'moment', version: '2.29.0' },
    ])
    expect(momentNoSuffix).toHaveLength(1)
    expect(momentNoSuffix[0]?.cves).toContain('CVE-2022-31129')

    const momentWithSuffix = findVulnerabilities([
      { name: 'Moment.js', version: '2.29.0' },
    ])
    expect(momentWithSuffix).toHaveLength(1)
    expect(momentWithSuffix[0]?.cves).toContain('CVE-2022-31129')

    const handlebarsWithSuffix = findVulnerabilities([
      { name: 'Handlebars.js', version: '4.7.6' },
    ])
    expect(handlebarsWithSuffix).toHaveLength(1)
    expect(handlebarsWithSuffix[0]?.cves).toContain('CVE-2021-23369')

    const jqueryUi = findVulnerabilities([
      { name: 'jQuery UI', version: '1.13.1' },
    ])
    expect(jqueryUi).toHaveLength(1)
    expect(jqueryUi[0]?.cves).toContain('CVE-2022-31160')

    const angularJs = findVulnerabilities([
      { name: 'AngularJS', version: '1.7.9' },
    ])
    expect(angularJs).toHaveLength(1)
    expect(angularJs[0]?.cves).toContain('CVE-2020-7676')
  })

  it('keeps the highest severity rule when multiple rules match the same library', () => {
    const matches = findVulnerabilities([
      { name: 'jQuery', version: '1.8.3' },
    ])
    expect(matches).toHaveLength(1)
    expect(matches[0]?.severity).toBe('high')
    expect(matches[0]?.cves).toContain('CVE-2012-6708')
  })

  it('compares semantic versions conservatively', () => {
    expect(versionLessThan('3.4.1', '3.5.0')).toBe(true)
    expect(versionLessThan('3.5.0', '3.5.0')).toBe(false)
    expect(versionLessThan('v2.29.3', '2.29.4')).toBe(true)
    expect(versionLessThan(undefined, '1.0.0')).toBe(false)
    expect(versionLessThan('unknown', '1.0.0')).toBe(false)
  })
})
