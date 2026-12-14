<script setup lang="ts">
const { size = 'md', tag = 'span' } = defineProps<{
  size?: 'sm' | 'md' | 'lg'
  tag?: 'span' | 'h1'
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
    case 'lg': return 'text-title text-highlighted'
    case 'sm': return 'text-xs font-semibold text-highlighted'
    case 'md':
    default: return 'text-sm font-semibold text-highlighted'
  }
})
</script>

<template>
  <span class="inline-flex items-center gap-2">
    <UnlighthouseMark :size="markSize" />
    <component :is="tag" :class="wordmarkClass">
      Unlighthouse
    </component>
    <slot />
  </span>
</template>
