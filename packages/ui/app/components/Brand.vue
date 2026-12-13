<script setup lang="ts">
const { variant = 'mono', size = 'md', tag = 'span' } = defineProps<{
  variant?: 'mono' | 'beacon' | 'active'
  size?: 'sm' | 'md' | 'lg'
  tag?: 'span' | 'h1'
}>()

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
    <BrandMark :variant="variant" :size="size" />
    <component :is="tag" :class="wordmarkClass">
      Unlighthouse
    </component>
    <slot />
  </span>
</template>
