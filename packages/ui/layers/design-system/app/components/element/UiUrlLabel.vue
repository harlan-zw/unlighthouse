<script setup lang="ts">
import { computed } from 'vue'
import { NuxtLink } from '#components'
import { prettifyUrl, safeHttpHref, urlHostname } from '../../../shared/utils/urls'

const {
  url,
  favicon = true,
  faviconSize = 16,
  external = false,
  showPath = true,
  label,
  to,
} = defineProps<{
  /** A full URL, bare hostname, or `sc-domain:` value. */
  url: string
  /** Render the favicon for the host. */
  favicon?: boolean
  faviconSize?: number
  /** Render as an external link that opens the URL in a new tab. */
  external?: boolean
  /** Keep the path in the label; when false only the hostname is shown. */
  showPath?: boolean
  /** Override the auto-derived label text (e.g. an already-compacted path)
   *  while the favicon/href still resolve from `url`. */
  label?: string
  /** Internal deep link — renders the label as a `NuxtLink` (`:to`, never
   *  `@click`). Ignored when `external` is set (that already opens `url` in
   *  a new tab via a real anchor). */
  to?: string
}>()

const host = computed(() => urlHostname(url))
const displayLabel = computed(() => label ?? (showPath
  ? prettifyUrl(url)
  : host.value))
// A URL with a scheme links only when the scheme is http(s), so
// `javascript://%0A…` renders as plain text. A bare host or `sc-domain:`
// value links to its https origin.
const href = computed(() => {
  if (!external)
    return undefined
  const trimmed = url.trim()
  if (/^[a-z][\w+.-]*:\/\//i.test(trimmed))
    return safeHttpHref(trimmed)
  return host.value
    ? safeHttpHref(`https://${host.value}`)
    : undefined
})
const isExternalLink = computed(() => !!href.value)
const isLink = computed(() => isExternalLink.value || (!external && !!to))
</script>

<template>
  <component
    :is="isExternalLink ? 'a' : (!external && to ? NuxtLink : 'span')"
    :href="href"
    :to="!external && to ? to : undefined"
    :target="isExternalLink ? '_blank' : undefined"
    :rel="isExternalLink ? 'noopener' : undefined"
    class="inline-flex min-w-0 max-w-full items-center gap-1.5"
    :class="isLink ? 'group/url transition-colors hover:text-primary' : ''"
  >
    <UiFavicon
      v-if="favicon && host"
      :domain="host"
      :size="faviconSize"
      :alt="`${host} favicon`"
    />
    <span translate="no" class="truncate text-sm">{{ displayLabel }}</span>
    <span v-if="isExternalLink" class="sr-only">(opens in new tab)</span>
    <UiIcon
      v-if="isExternalLink"
      name="external"
      class="size-3 shrink-0 text-dimmed opacity-0 transition-opacity group-hover/url:opacity-100"
      aria-hidden="true"
    />
  </component>
</template>
