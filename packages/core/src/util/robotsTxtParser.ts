export interface RobotsGroupResolved {
  comment: string[]
  disallow: string[]
  allow: string[]
  userAgent: string[]
  host?: string
  // runtime optimization
  _indexable: boolean
  _rules: { pattern: string, allow: boolean }[]
}

/**
 * We're going to read the robots.txt and extract any disallow or sitemaps rules from it.
 *
 * We're going to use the Google specification, the keys should be checked:
 *
 * - user-agent: identifies which crawler the rules apply to.
 * - allow: a URL path that may be crawled.
 * - disallow: a URL path that may not be crawled.
 * - sitemap: the complete URL of a sitemap.
 * - host: the host name of the site, this is optional non-standard directive.
 *
 * @param s robots.txt file contents
 * @see https://developers.google.com/search/docs/crawling-indexing/robots/robots_txt
 */
export function parseRobotsTxt(s: string) {
  // then we'll extract the disallow and sitemap rules
  const groups: RobotsGroupResolved[] = []
  const sitemaps: string[] = []
  let createNewGroup = false
  let currentGroup: RobotsGroupResolved = {
    comment: [], // comments are too hard to parse in a logical order, we'll just omit them
    disallow: [],
    allow: [],
    userAgent: [],
    _indexable: true,
    _rules: [],
  }
  // read the contents
  for (const line of s.split('\n')) {
    // drop comments, whole-line or trailing
    const commentIndex = line.indexOf('#')
    const content = commentIndex === -1 ? line : line.substring(0, commentIndex)
    const sepIndex = content.indexOf(':')
    // may not exist for comments
    if (sepIndex === -1)
      continue
    // get the rule, pop before the first :, directive names are case-insensitive
    const rule = content.substring(0, sepIndex).trim().toLowerCase()
    const val = content.substring(sepIndex + 1).trim()

    switch (rule) {
      case 'user-agent':
        if (createNewGroup) {
          groups.push({
            ...currentGroup,
          })
          currentGroup = {
            comment: [],
            disallow: [],
            allow: [],
            userAgent: [],
            _indexable: true,
            _rules: [],
          }
          createNewGroup = false
        }
        currentGroup.userAgent.push(val)
        break
      case 'allow':
        currentGroup.allow.push(val)
        createNewGroup = true
        break
      case 'disallow':
        currentGroup.disallow.push(val)
        createNewGroup = true
        break
      case 'sitemap':
        sitemaps.push(val)
        break
      case 'host':
        currentGroup.host = val
        break
    }
  }
  // push final stack
  groups.push({
    ...currentGroup,
  })
  return {
    groups: groups.map(normalizeGroup),
    sitemaps,
  }
}

function asArray(v: any) {
  return typeof v === 'undefined' ? [] : (Array.isArray(v) ? v : [v])
}

function normalizeGroup(group: RobotsGroupResolved): RobotsGroupResolved {
  const disallow = asArray(group.disallow) // we can have empty disallow
  const allow = asArray(group.allow).filter(rule => Boolean(rule))
  return {
    ...group,
    userAgent: group.userAgent ? asArray(group.userAgent) : ['*'],
    disallow,
    allow,
    _indexable: !disallow.includes('/'),
    _rules: [
      ...disallow.filter(Boolean).map(r => ({ pattern: r, allow: false })),
      ...allow.map(r => ({ pattern: r, allow: true })),
    ],
  }
}
