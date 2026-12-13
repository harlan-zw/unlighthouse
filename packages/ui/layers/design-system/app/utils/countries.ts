import type { UiIcon } from '../shared/ui-icons'
import { DISPLAY_LOCALE } from '../composables/formatting'
import { countryData, UNKNOWN_REGION_CODES } from './country-data'

export { countryData } from './country-data'

// Convert country code to circle-flags icon name
export function countryCodeToFlagIcon(code: string): UiIcon {
  if (!code)
    return 'globe'
  const lowerCode = code.toLowerCase()
  // There is no `zz` flag (nor should there be) — the globe IS the answer.
  if (UNKNOWN_REGION_CODES.has(lowerCode))
    return 'globe'
  const data = countryData[lowerCode]
  const alpha2 = data?.alpha2 || (lowerCode.length === 2
    ? lowerCode
    : null)
  if (!alpha2)
    return 'globe'
  return `i-circle-flags-${alpha2}`
}

// Localized region-name lookup. The bundled `name` field is English-only, so
// prefer `Intl.DisplayNames` in the pinned display locale (formatting.ts): the
// runtime locale differs between server and browser and broke hydration
// and fall back to the map → raw code when the runtime lacks region data.
let regionDisplay: Intl.DisplayNames | null | undefined
function getRegionDisplay(): Intl.DisplayNames | null {
  if (regionDisplay !== undefined)
    return regionDisplay
  try {
    regionDisplay = new Intl.DisplayNames(DISPLAY_LOCALE, { type: 'region' })
  }
  catch {
    regionDisplay = null // runtime without region display data
  }
  return regionDisplay
}

// Get country display name from code
export function getCountryName(code: string, fallback?: string): string {
  if (!code)
    return fallback || 'Unknown'
  const lowerCode = code.toLowerCase()
  // Ahead of the Intl lookup on purpose: CLDR titles this "Unknown Region",
  // which reads as a proper noun in a list of real ones.
  if (UNKNOWN_REGION_CODES.has(lowerCode))
    return 'Unknown region'
  const data = countryData[lowerCode]
  // MUST be uppercased before `.of()`. V8 does not canonicalise the region
  // subtag: `.of('us')` returns the string `'us'` while `.of('US')` returns
  // "United States". `countryData` stores alpha-2 lowercase (it feeds the
  // `i-circle-flags-*` name), so passing it straight through made every
  // mapped country render as its own lowercase code.
  const alpha2 = (data?.alpha2 || (code.length === 2
    ? code
    : '')).toUpperCase() || null
  if (alpha2) {
    // `.of()` echoes the input back when it can't resolve the region.
    const localized = getRegionDisplay()?.of(alpha2)
    if (localized && localized.toUpperCase() !== alpha2)
      return localized
  }
  return data?.name || fallback || code.toUpperCase()
}

// Shorter aliases used at call sites.
export { countryCodeToFlagIcon as countryFlag, getCountryName as countryName }
