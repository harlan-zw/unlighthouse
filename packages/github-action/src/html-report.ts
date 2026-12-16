const routePattern = /^\/(?:[\w.-]+(?:\/[\w.-]+)*\/?)?$/
export function isRoute(path: string) {
  return routePattern.test(path) && !path.split('/').some(part => part === '.' || part === '..')
}

// Bump the profile when changing the pinned auditor, device or rules.
export const profile = 'html-mobile-v2'
export const categories = {
  'seo': 'SEO',
  'accessibility': 'Accessibility',
  'performance': 'Performance',
  'best-practices': 'Best practices',
}

export const checks = {
  title: {
    audit: 'document-title',
    category: 'seo',
    label: 'Page title',
    issue: 'Page title missing',
    fix: 'Add a descriptive `<title>` inside `<head>`.',
  },
  description: {
    audit: 'meta-description',
    category: 'seo',
    label: 'Meta description',
    issue: 'Meta description missing',
    fix: 'Add a `<meta name="description">` tag with nonempty `content` inside `<head>`.',
  },
  main: {
    audit: 'landmark-one-main',
    category: 'accessibility',
    label: 'Main landmark',
    issue: 'Main landmark missing',
    fix: 'Wrap the primary content in a `<main>` element.',
  },
  lang: {
    audit: 'html-has-lang',
    category: 'accessibility',
    label: 'Page language',
    issue: 'Page language missing',
    fix: 'Set the `lang` attribute on `<html>` to the page language.',
  },
  alt: {
    audit: 'image-alt',
    category: 'accessibility',
    label: 'Image alternatives',
    issue: 'Image lacks alternative text',
    fix: 'Describe informative images. Use `alt=""` for decorative images.',
  },
  button: {
    audit: 'button-name',
    category: 'accessibility',
    label: 'Button names',
    issue: 'Button lacks a name',
    fix: 'Give each button visible text or an accessible name.',
  },
  link: {
    audit: 'link-name',
    category: 'accessibility',
    label: 'Link names',
    issue: 'Link lacks a name',
    fix: 'Give each link descriptive text or an accessible name.',
  },
  label: {
    audit: 'label',
    category: 'accessibility',
    label: 'Form labels',
    issue: 'Form control lacks a label',
    fix: 'Associate a label with each form control.',
  },
  headings: {
    audit: 'heading-order',
    category: 'accessibility',
    label: 'Heading order',
    issue: 'Heading level skipped',
    fix: 'Use consecutive heading levels for nested sections.',
  },
  viewport: {
    audit: 'viewport-insight',
    category: 'performance',
    label: 'Mobile viewport',
    issue: 'Mobile viewport missing or invalid',
    fix: 'Set `width=device-width` in the viewport meta tag.',
  },
  doctype: {
    audit: 'doctype',
    category: 'best-practices',
    label: 'Document type',
    issue: 'Document type missing or invalid',
    fix: 'Start the document with `<!doctype html>`.',
  },
} as const

export type Check = keyof typeof checks
export const keys = Object.keys(checks) as Check[]

export function mapChecks<T>(read: (key: Check) => T) {
  return Object.fromEntries(keys.map(key => [
    key,
    read(key),
  ])) as Record<Check, T>
}

export type Observation = boolean | 'notApplicable' | null
export type Evidence = Record<Check, [Observation, Observation]>
export type Result = 'new' | 'passed' | 'existing' | 'unknown'
export function checkResult(was: Observation | undefined, now: Observation): Result {
  if (typeof now !== 'boolean' || typeof was !== 'boolean')
    return 'unknown'
  if (now)
    return 'passed'
  return was ? 'new' : 'existing'
}

export interface Report {
  baseline?: string
  scanAttempt?: string
  source: 'preview' | 'build'
  profile: typeof profile
  complete: number
  total: number
  pages: Array<{ path: string, evidence?: Evidence } & Record<Check, Result>>
}
