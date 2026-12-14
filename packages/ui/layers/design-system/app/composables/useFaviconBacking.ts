import { computed, onMounted, ref, watch } from 'vue'
import { useColorMode } from '#imports'

/**
 * Adaptive favicon backing. Many real favicons (zhead's dark triangle, GitHub's
 * octocat, Vercel's near-black square) carry no usable contrast against one of the
 * two dashboard themes and visually vanish. Rather than blanket every favicon with
 * a light tile (which would needlessly flatten brand-colour favicons), we sample
 * each favicon's dominant luminance once and only add a tile in the theme where it
 * would otherwise disappear.
 *
 * Sampling requires a canvas read, so the favicon MUST be same-origin — UiFavicon
 * serves it through `/api/favicon` for exactly this reason. A cross-origin image
 * taints the canvas and `getImageData` throws; we treat that as `unknown` (no
 * backing) so the component still renders, just without the adaptive remedy.
 */
export type FaviconTone = 'dark' | 'light' | 'neutral' | 'unknown'
export type FaviconBacking = 'light' | 'dark' | 'none'

// Dominant luminance below DARK reads as "dark ink/fill" (needs a light tile on
// dark themes); above LIGHT reads as "light ink" (needs a dark tile on light
// themes). The wide neutral band keeps colourful favicons (Stripe, Cloudflare,
// npm) untouched on both themes.
const DARK = 0.22
const LIGHT = 0.8

// Per-domain memo: sample at most once per domain per session and persist
// across sessions to avoid a backing flash.
//
// The persisted half now EXPIRES, because a domain's classification is no
// longer stable for all time. `/api/favicon` used to answer from Google's copy,
// which never changed; it now serves the mark the Crawl captured, so a Site
// that rebrands from a dark glyph to a light one changes which tile it needs.
// Without an expiry a returning viewer would keep the wrong backing for good,
// and a stored tone is only a flash-avoidance optimisation, never a fact worth
// defending.
const memo = new Map<string, FaviconTone>()
const LS_KEY = 'ui-favicon-tone-v2'
const MEMO_TTL_MS = 7 * 24 * 60 * 60 * 1000
interface StoredMemo { at: number, tones: Record<string, FaviconTone> }
let hydrated = false

function hydrate() {
  if (hydrated || !import.meta.client)
    return
  hydrated = true
  try {
    const stored = JSON.parse(localStorage.getItem(LS_KEY) ?? 'null') as StoredMemo | null
    if (!stored || Date.now() - stored.at >= MEMO_TTL_MS)
      return
    for (const [k, v] of Object.entries(stored.tones)) memo.set(k, v)
  }
  catch {
    // Corrupt cache is not worth surfacing; fall back to re-sampling.
  }
}

function persist() {
  if (!import.meta.client)
    return
  try {
    localStorage.setItem(LS_KEY, JSON.stringify({
      at: Date.now(),
      tones: Object.fromEntries(memo),
    } satisfies StoredMemo))
  }
  catch {
    // Storage full / disabled — sampling still works, just not cached cross-session.
  }
}

function classifyTone(img: HTMLImageElement): FaviconTone {
  const n = 32
  const canvas = document.createElement('canvas')
  canvas.width = n
  canvas.height = n
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx)
    return 'unknown'
  ctx.drawImage(img, 0, 0, n, n)

  let data: Uint8ClampedArray
  try {
    data = ctx.getImageData(0, 0, n, n).data
  }
  catch {
    return 'unknown' // tainted canvas (cross-origin favicon)
  }

  // Mean relative luminance over the visible ink, weighted by alpha so soft
  // edges don't drag a solid glyph toward neutral.
  let lumSum = 0
  let alphaSum = 0
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3] ?? 0
    if (a < 16)
      continue
    const r = data[i] ?? 0
    const g = data[i + 1] ?? 0
    const b = data[i + 2] ?? 0
    const l = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255
    lumSum += l * a
    alphaSum += a
  }
  if (alphaSum === 0)
    return 'unknown' // fully transparent / empty
  const meanLum = lumSum / alphaSum
  if (meanLum < DARK)
    return 'dark'
  if (meanLum > LIGHT)
    return 'light'
  return 'neutral'
}

export function useFaviconBacking(domain: () => string) {
  // Start 'unknown' on both server and first client render so SSR HTML and
  // hydration agree; only read the cross-session cache after mount. Otherwise a
  // cached tone would diverge from the server's 'unknown' → favicon-tile
  // hydration mismatch.
  const tone = ref<FaviconTone>('unknown')
  onMounted(() => {
    hydrate()
    tone.value = memo.get(domain()) ?? 'unknown'
  })
  watch(domain, d => (tone.value = memo.get(d) ?? 'unknown'))

  /**
   * Classify the favicon `image` and remember the result for its domain.
   *
   * Takes the element, never a `load` event. A cached favicon is `complete`
   * before hydration, so no `load` event fires and the caller samples it after
   * mount instead.
   */
  function sample(image: HTMLImageElement) {
    const key = domain()
    const cached = memo.get(key)
    if (cached) {
      tone.value = cached
      return
    }
    // An image the browser has not decoded carries no pixels. Sampling it would
    // remember a blank canvas as this domain's tone for the whole session.
    if (!image.naturalWidth || !image.naturalHeight)
      return
    const t = classifyTone(image)
    memo.set(key, t)
    persist()
    tone.value = t
  }

  const colorMode = useColorMode()
  const backing = computed<FaviconBacking>(() => {
    const isDark = colorMode.value === 'dark'
    // We only ever add the tile in the theme where the favicon would vanish; in
    // the other theme its native contrast is fine, so we leave it bare and keep
    // any brand colour. The tile uses `bg-inverted`, which resolves to the right
    // shade automatically: white on dark themes, dark on light themes — i.e.
    // exactly the surface a vanishing favicon needs in the theme we apply it.
    if (tone.value === 'dark')
      return isDark ? 'light' : 'none'
    if (tone.value === 'light')
      return isDark ? 'none' : 'dark'
    return 'none'
  })

  return { backing, sample }
}
