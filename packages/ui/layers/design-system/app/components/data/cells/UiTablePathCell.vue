<script setup lang="ts">
import { computed } from 'vue'
import { safeHttpHref, splitPageLabelTail } from '../../../../shared/utils/urls'

const {
  url,
  label,
  to,
  maxWidth = '280px',
  external = true,
} = defineProps<{
  url: string
  /** Display text. Defaults to the pathname portion of url. */
  label?: string
  /** Internal route. When set, renders NuxtLink to this route instead of an external anchor. */
  to?: string
  maxWidth?: string
  /** Show external open icon on hover/focus. Defaults to true when no internal `to` is provided. */
  external?: boolean
}>()

const display = computed(() => {
  if (label)
    return label
  try {
    const u = new URL(url)
    return u.pathname + u.search
  }
  catch {
    return url
  }
})

// Rows in one column share a long prefix. The lead shrinks first, so the
// ellipsis lands before the last segment and that segment stays readable.
const parts = computed(() => splitPageLabelTail(display.value))

// `url` is stored data (Search Console pages, sitemap entries). An unfiltered
// `href` would run a `javascript:` value on click, so only http(s) reaches the
// anchor and anything else renders as inert text.
const safeHref = computed(() => safeHttpHref(url))
</script>

<template>
  <!-- One tooltip holds the absolute URL. A native `title` on the link drew a
       second one on top of it. -->
  <UiTooltip :text="url">
    <div class="group/path inline-flex items-center gap-1.5 min-w-0">
      <NuxtLink
        v-if="to"
        :to="to"
        class="flex min-w-0 items-baseline font-sans text-xs text-default hover:text-primary focus-visible:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded transition-colors"
        :style="{ maxWidth }"
      >
        <span class="truncate text-muted">{{ parts.lead }}</span><span class="max-w-[70%] shrink-0 truncate">{{ parts.tail }}</span>
      </NuxtLink>
      <a
        v-else-if="safeHref"
        :href="safeHref"
        target="_blank"
        rel="noopener noreferrer"
        class="flex min-w-0 items-baseline font-sans text-xs text-default hover:text-primary focus-visible:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded transition-colors"
        :style="{ maxWidth }"
      ><span class="truncate text-muted">{{ parts.lead }}</span><span class="max-w-[70%] shrink-0 truncate">{{ parts.tail }}</span></a>
      <span
        v-else
        class="flex min-w-0 items-baseline font-sans text-xs text-default"
        :style="{ maxWidth }"
      ><span class="truncate text-muted">{{ parts.lead }}</span><span class="max-w-[70%] shrink-0 truncate">{{ parts.tail }}</span></span>
      <UiIcon
        v-if="external && !to && safeHref"
        name="arrow-up-right"
        class="size-3 text-dimmed opacity-0 group-hover/path:opacity-100 group-focus-within/path:opacity-100 transition-opacity shrink-0"
        aria-hidden="true"
      />
    </div>
  </UiTooltip>
</template>
