<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { DISPLAY_LOCALE, formatTimeAgo, toTimestampDate } from '../../composables/formatting'

// Hydration-safe relative time. A bare relative string (e.g. "5m ago") is
// derived from Date.now(), so it differs between the server render and client
// hydration and trips a mismatch. This renders the *absolute* date during SSR
// and the first client paint (identical on both), then swaps to the live
// relative string after mount. The absolute date is always available in `title`.
const { date, fallback = '—', format = 'narrow' } = defineProps<{
  /** Unix seconds or milliseconds (number), an ISO/date string, or a Date. */
  date: number | string | Date | null | undefined
  /** Shown when `date` is null/invalid. */
  fallback?: string
  /** `narrow` for dense cells, `long` where the value stands alone, `absolute` for a scheduled time. */
  format?: 'narrow' | 'long' | 'absolute'
}>()

// The server's timezone and the browser's can differ. Render in UTC through
// hydration, then switch the title to the viewer's timezone after mount
// alongside the relative display text. The locale stays pinned throughout.
const hydrationAbsoluteFormat = new Intl.DateTimeFormat(DISPLAY_LOCALE, {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'UTC',
})
const localAbsoluteFormat = new Intl.DateTimeFormat(DISPLAY_LOCALE, { dateStyle: 'medium', timeStyle: 'short' })

const parsed = computed(() => {
  if (date == null)
    return null
  const d = toTimestampDate(date)
  return Number.isNaN(d.getTime())
    ? null
    : d
})

const mounted = ref(false)
onMounted(() => {
  mounted.value = true
})

const absolute = computed(() => {
  if (!parsed.value)
    return ''
  return (mounted.value ? localAbsoluteFormat : hydrationAbsoluteFormat).format(parsed.value)
})
const display = computed(() => {
  if (!parsed.value)
    return fallback
  // `formatTimeAgo` (and thus Date.now()) is only read after mount — never on
  // the server — so SSR and first-paint HTML stay identical.
  return mounted.value && format !== 'absolute'
    ? (formatTimeAgo(date, format) ?? absolute.value)
    : absolute.value
})
</script>

<template>
  <time v-if="parsed" :datetime="parsed.toISOString()" :title="absolute">{{ display }}</time>
  <span v-else>{{ fallback }}</span>
</template>
