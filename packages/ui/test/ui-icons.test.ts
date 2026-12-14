import { createRequire } from 'node:module'
import { getIconData } from '@iconify/utils'
import { describe, expect, it } from 'vitest'
import { iconAliasMap, iconBundleList, iconMapFor, resolveUiIcon } from '../layers/design-system/shared/icons'
import { ICON_ALIASES } from '../layers/design-system/shared/icons/registry'

const require = createRequire(new URL('../package.json', import.meta.url))
const hugeicons = require('@iconify-json/hugeicons/icons.json') as Parameters<typeof getIconData>[0]
const lucide = require('@iconify-json/lucide/icons.json') as Parameters<typeof getIconData>[0]

function parseResolvedId(id: string): { prefix: 'hugeicons' | 'lucide', name: string } | null {
  if (id.startsWith('i-hugeicons-')) {
    return {
      prefix: 'hugeicons',
      name: id.slice('i-hugeicons-'.length),
    }
  }
  if (id.startsWith('i-lucide-')) {
    return {
      prefix: 'lucide',
      name: id.slice('i-lucide-'.length),
    }
  }
  return null
}

function parseBundleEntry(id: string): { prefix: 'hugeicons' | 'lucide', name: string } | null {
  if (id.startsWith('hugeicons:')) {
    return {
      prefix: 'hugeicons',
      name: id.slice('hugeicons:'.length),
    }
  }
  if (id.startsWith('lucide:')) {
    return {
      prefix: 'lucide',
      name: id.slice('lucide:'.length),
    }
  }
  return null
}

function expectInstalledIcon(parsed: { prefix: 'hugeicons' | 'lucide', name: string } | null, label: string) {
  expect(parsed, label).not.toBeNull()
  const collection = parsed!.prefix === 'hugeicons'
    ? hugeicons
    : lucide
  expect(getIconData(collection, parsed!.name)?.body, label).toMatch(/<[^>]+>/)
}

describe('ui icon registry', () => {
  it('resolves semantic icon roles before rendering', () => {
    expect(resolveUiIcon('add')).toBe('i-hugeicons-add-01')
    expect(resolveUiIcon('help')).toBe('i-hugeicons-help-circle')
    expect(resolveUiIcon('accessibility', 'hugeicons')).toBe('i-hugeicons-accessibility')
    expect(resolveUiIcon('hourglass', 'hugeicons')).toBe('i-hugeicons-hourglass')
    expect(resolveUiIcon('cloud-off', 'hugeicons')).toBe('i-hugeicons-cloud-off')
    expect(resolveUiIcon('loading', 'hugeicons')).toBe('i-lucide-loader-circle')
    expect(resolveUiIcon('i-hugeicons-radar-01')).toBe('i-hugeicons-radar-01')
    expect(resolveUiIcon('unknown-icon')).toBe('unknown-icon')
  })

  it('maps every active Hugeicons role to an installed icon', () => {
    for (const [role, id] of Object.entries(iconMapFor('hugeicons')))
      expectInstalledIcon(parseResolvedId(id), `${role} -> ${id}`)
  })

  it('bundles every active Hugeicons icon used by roles and aliases', () => {
    const bundle = new Set(iconBundleList('hugeicons'))

    for (const [role, id] of Object.entries(iconMapFor('hugeicons'))) {
      const parsed = parseResolvedId(id)
      expect(parsed, `${role} -> ${id}`).not.toBeNull()
      expect(bundle, `${role} -> ${id}`).toContain(`${parsed!.prefix}:${parsed!.name}`)
    }

    for (const [alias, role] of Object.entries(ICON_ALIASES)) {
      const resolved = resolveUiIcon(role, 'hugeicons')
      const parsed = resolved
        ? parseResolvedId(resolved)
        : null
      expect(parsed, `${alias} -> ${role}`).not.toBeNull()
      expect(bundle, `${alias} -> ${role}`).toContain(`${parsed!.prefix}:${parsed!.name}`)
    }
  })

  it('keeps alias and client bundle Hugeicons and Lucide names installable', () => {
    for (const [name, id] of Object.entries(iconAliasMap('hugeicons')))
      expectInstalledIcon(parseBundleEntry(id), `${name} -> ${id}`)

    for (const id of iconBundleList('hugeicons'))
      expectInstalledIcon(parseBundleEntry(id), id)
  })
})
