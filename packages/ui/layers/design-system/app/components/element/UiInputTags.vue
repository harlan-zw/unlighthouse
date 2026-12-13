<script setup lang="ts">
import type { InputTagsProps } from '@nuxt/ui'

/**
 * UiInputTags — the single legal entry point for a list of typed terms
 * (brand terms, keywords, competitor domains). Raw `<UInputTags>` is
 * ESLint-banned via `eslint/selectors.ts`.
 *
 * It owns what every caller repeated: a comma or new line separates terms, a
 * pasted list and a blurred draft both become tags, terms are trimmed, and a
 * term that differs from an existing one only by case is dropped, so
 * "nuxt seo" never sits beside "Nuxt SEO". Rows are 44px on touch.
 */

defineOptions({ inheritAttrs: false })

const {
  delimiter = /[,\n]/,
  addOnPaste = true,
  addOnBlur = true,
  ...rest
} = defineProps<Props>()
type Props = Omit<InputTagsProps<string>, 'modelValue' | 'defaultValue'>
const terms = defineModel<string[]>({
  default: () => [],
})

/** Trim, drop empties and case-insensitive repeats, keeping the first spelling. */
function normalize(next: unknown): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of Array.isArray(next)
    ? next
    : []) {
    const term = String(raw).trim()
    const key = term.toLowerCase()
    if (!term || seen.has(key))
      continue
    seen.add(key)
    out.push(term)
  }
  return out
}
</script>

<template>
  <UInputTags
    v-bind="{ ...rest, ...$attrs }"
    :model-value="terms"
    :delimiter="delimiter"
    :add-on-paste="addOnPaste"
    :add-on-blur="addOnBlur"
    class="min-h-11 sm:min-h-0"
    @update:model-value="terms = normalize($event)"
  >
    <template v-for="(_, name) in ($slots as Record<string, unknown>)" #[name]="slotProps" :key="name">
      <slot :name="name" v-bind="slotProps || {}" />
    </template>
  </UInputTags>
</template>
