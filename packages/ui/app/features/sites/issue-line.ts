export interface IssueCount {
  issues: number | null
  added: number | null
  fixed: number | null
}

function plural(count: number): string {
  return `${count} ${count === 1
    ? 'issue'
    : 'issues'}`
}

/** Every number, for a card that already asks for attention. */
export function issueSummary(count: IssueCount | null): string | null {
  if (count?.issues == null)
    return null
  return [
    plural(count.issues),
    count.added
      ? `${count.added} new`
      : null,
    count.fixed
      ? `${count.fixed} fixed`
      : null,
  ].filter(Boolean).join(', ')
}

/** Only news, for a steady site. An unchanged count is not news. */
export function issueNews(count: IssueCount | null): string | null {
  return count?.added
    ? `${count.added} new ${count.added === 1
      ? 'issue'
      : 'issues'}`
    : null
}
