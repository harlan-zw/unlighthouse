/**
 * The app's own theme-aware favicon and touch icon, set under `favicon` in
 * app.config. Every path is optional: the layer ships no brand images, so an
 * unset path emits no link. A mode with no path of its own uses the other
 * mode's path.
 */
export interface AppFaviconConfig {
  /** Set false when a different module declares the favicon. */
  declareIcon?: boolean
  light?: string
  dark?: string
  appleTouchLight?: string
  appleTouchDark?: string
}

export type AppFaviconLink
  = { id: 'favicon', rel: 'icon', href: string, type?: string, sizes?: string }
    | { id: 'apple-touch-icon', rel: 'apple-touch-icon', href: string, sizes: string }

const MIME_BY_EXTENSION: Readonly<Record<string, string>> = {
  avif: 'image/avif',
  gif: 'image/gif',
  ico: 'image/x-icon',
  jpeg: 'image/jpeg',
  jpg: 'image/jpeg',
  png: 'image/png',
  svg: 'image/svg+xml',
  webp: 'image/webp',
}

/** The MIME type a favicon path declares, read from its extension. Undefined for an unknown extension. */
export function faviconMimeType(href: string): string | undefined {
  const path = href.split(/[?#]/, 1)[0] ?? ''
  const extension = /\.([a-z0-9]+)$/i.exec(path)?.[1]?.toLowerCase()
  return extension === undefined
    ? undefined
    : MIME_BY_EXTENSION[extension]
}

function pick(dark: boolean, light: string | undefined, darkPath: string | undefined): string | undefined {
  return dark
    ? (darkPath ?? light)
    : (light ?? darkPath)
}

function iconSizes(type: string | undefined): string | undefined {
  if (type === 'image/svg+xml')
    return 'any'
  if (type === 'image/x-icon')
    return undefined
  return '32x32'
}

/**
 * The head links for the app's favicon in one colour mode. The ids let an app
 * replace either link with its own `useHead` entry.
 */
export function appFaviconLinks(config: AppFaviconConfig | undefined, dark: boolean): AppFaviconLink[] {
  const links: AppFaviconLink[] = []
  const icon = pick(dark, config?.light, config?.dark)
  if (icon !== undefined && config?.declareIcon !== false) {
    const type = faviconMimeType(icon)
    const sizes = iconSizes(type)
    links.push({
      id: 'favicon',
      rel: 'icon',
      ...(type
        ? { type }
        : {}),
      ...(sizes
        ? { sizes }
        : {}),
      href: icon,
    })
  }
  const touch = pick(dark, config?.appleTouchLight, config?.appleTouchDark)
  if (touch !== undefined) {
    links.push({
      id: 'apple-touch-icon',
      rel: 'apple-touch-icon',
      sizes: '180x180',
      href: touch,
    })
  }
  return links
}
