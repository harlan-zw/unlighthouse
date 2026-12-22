<script setup lang="ts">
const { size = 'md', tag = 'span', compact = false } = defineProps<{
  size?: 'sm' | 'md' | 'lg'
  tag?: 'span' | 'h1'
  /** Show the mark alone on a phone, where the header carries more actions. */
  compact?: boolean
}>()

const markSize = computed(() => {
  switch (size) {
    case 'sm': return 20
    case 'lg': return 40
    case 'md':
    default: return 28
  }
})

const wordmarkClass = computed(() => {
  switch (size) {
    case 'lg': return 'text-3xl'
    case 'sm': return 'text-base'
    case 'md':
    default: return 'text-xl'
  }
})
</script>

<template>
  <span class="inline-flex items-center gap-2">
    <UnlighthouseMark :size="markSize" />
    <component :is="tag" class="ul-wordmark text-highlighted" :class="[wordmarkClass, compact ? 'max-sm:sr-only' : '']">
      unlighthouse
    </component>
    <slot />
  </span>
</template>
