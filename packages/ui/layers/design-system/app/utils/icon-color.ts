import { tryUseNuxtApp, useAppConfig } from 'nuxt/app'

export type IconColor
  = | 'neutral'
    | 'primary'
    | 'pro'
    | 'success'
    | 'warning'
    | 'error'
    | 'info'
    | 'gray'

/** The container fill and glyph colour classes one icon colour role paints. */
export interface IconColorClasses {
  bg: string
  text: string
}

/** A role name to its classes. A site adds or remaps roles in app.config. */
export type IconColorRoles = Readonly<Record<string, IconColorClasses>>

/**
 * The layer's icon colour roles. A site adds a role, or remaps one, under
 * `designSystem.iconColors` in its app.config. Tailwind only emits classes it
 * finds as literals in scanned source, so the site writes them there in full.
 */
export const ICON_COLOR_ROLES: Readonly<Record<IconColor, IconColorClasses>> = {
  neutral: { bg: 'bg-accented', text: 'text-muted' },
  primary: { bg: 'bg-primary/10', text: 'text-primary' },
  pro: { bg: 'bg-pro/10', text: 'text-pro' },
  success: { bg: 'bg-success/10', text: 'text-success' },
  warning: { bg: 'bg-warning/10', text: 'text-warning' },
  error: { bg: 'bg-error/10', text: 'text-error' },
  info: { bg: 'bg-info/10', text: 'text-info' },
  // 'gray' is a semantic alias for 'neutral': raw `gray-*` Tailwind utilities
  // render Tailwind's stock cold gray, not the app's warm-slate neutral ramp
  // (global.css re-derives `--color-slate-*`, not `--color-gray-*`), so this
  // reuses the same semantic tokens as 'neutral' rather than the raw hue.
  gray: { bg: 'bg-accented', text: 'text-muted' },
}

/**
 * Pure lookup: the classes for `color` in `roles`. An unknown or empty role
 * paints `neutral`.
 */
export function resolveIconColor(color: IconColor | string | null | undefined, roles: IconColorRoles = ICON_COLOR_ROLES): IconColorClasses {
  const neutral = roles.neutral ?? ICON_COLOR_ROLES.neutral
  if (!color)
    return neutral
  return roles[color] ?? neutral
}

/** The app.config roles, or none outside a Nuxt app. */
function siteIconColorRoles(): IconColorRoles | undefined {
  if (!tryUseNuxtApp())
    return undefined
  return useAppConfig().designSystem?.iconColors as IconColorRoles | undefined
}

/**
 * The classes for an icon colour role, including roles the site adds in
 * app.config. Call it from component setup or render, where the Nuxt app is
 * available. Each call reads app.config live, site role first, then layer
 * role. A merged copy cached per config object went stale when a role was
 * added to that same object after the first lookup.
 */
export function getIconColor(color: IconColor | string | null | undefined): IconColorClasses {
  const site = siteIconColorRoles()
  const neutral = site?.neutral ?? ICON_COLOR_ROLES.neutral
  if (!color)
    return neutral
  return site?.[color] ?? (ICON_COLOR_ROLES as IconColorRoles)[color] ?? neutral
}
