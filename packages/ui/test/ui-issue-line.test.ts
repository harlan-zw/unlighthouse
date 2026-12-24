import { describe, expect, it } from 'vitest'
import { issueNews, issueSummary } from '../app/features/sites/issue-line'

describe('issue text', () => {
  it('gives every number that is not zero', () => {
    expect(issueSummary({ issues: 48, added: 11, fixed: 2 })).toBe('48 issues, 11 new, 2 fixed')
    expect(issueSummary({ issues: 1, added: 0, fixed: 0 })).toBe('1 issue')
    expect(issueSummary({ issues: 0, added: null, fixed: null })).toBe('0 issues')
  })

  it('says nothing when the scan has no results', () => {
    expect(issueSummary({ issues: null, added: null, fixed: null })).toBeNull()
    expect(issueSummary(null)).toBeNull()
  })

  it('treats only new issues as news', () => {
    expect(issueNews({ issues: 9, added: 1, fixed: 0 })).toBe('1 new issue')
    expect(issueNews({ issues: 9, added: 3, fixed: 1 })).toBe('3 new issues')
    expect(issueNews({ issues: 9, added: 0, fixed: 4 })).toBeNull()
  })
})
