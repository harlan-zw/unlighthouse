<script setup lang="ts">
// A scan option that is on or off. The diamond carries the state without colour.
const { label } = defineProps<{ label: string }>()
const pressed = defineModel<boolean>({ required: true })
</script>

<template>
  <button
    type="button"
    :aria-pressed="pressed"
    class="inline-flex min-h-11 sm:min-h-9 cursor-pointer items-center gap-2 rounded-full border border-default px-4 text-sm font-emphasis transition-colors hover:border-accented hover:bg-(--ui-hover-bg) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--ui-text-highlighted)"
    :class="pressed ? 'text-highlighted' : 'text-muted'"
    @click="pressed = !pressed"
  >
    <span
      aria-hidden="true"
      class="size-2 shrink-0 rotate-45 border border-current"
      :class="pressed ? 'bg-current' : ''"
    />
    {{ label }}
  </button>
</template>
