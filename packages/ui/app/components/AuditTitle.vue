<script setup lang="ts">
// Lighthouse writes audit titles in Markdown. Show the code spans as code.
const { title } = defineProps<{ title: string }>()
const parts = computed(() => title.split(/`([^`]+)`/).map((text, index) => ({ text, code: index % 2 === 1 })).filter(part => part.text))
</script>

<template>
  <span><template v-for="(part, index) in parts" :key="index"><code v-if="part.code" class="rounded-[0.3em] bg-(--ui-bg-elevated) px-[0.3em] py-[0.1em] font-mono text-[0.88em]">{{ part.text }}</code><template v-else>{{ part.text }}</template></template></span>
</template>
