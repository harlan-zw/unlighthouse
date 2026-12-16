<script setup lang="ts">
import { computed } from 'vue'
import { codeSegments } from '../format'

const { text } = defineProps<{ text: string }>()

const segments = computed(() => codeSegments(text))
</script>

<template>
  <template v-for="(segment, index) in segments" :key="index">
    <code v-if="segment.code">{{ segment.text }}</code>
    <template v-else>
      {{ segment.text }}
    </template>
  </template>
</template>
