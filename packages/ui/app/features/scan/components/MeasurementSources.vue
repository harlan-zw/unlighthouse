<script setup lang="ts">
import type { PerformanceSource } from '@unlighthouse/contracts/types/atoms'
import { performanceSourceDetails } from '~/features/scan/pack-presentation'

const props = defineProps<{ sources: PerformanceSource[] }>()
const descriptions = computed(() => [
  ...new Set(props.sources.map(source => performanceSourceDetails(source).join(' · '))),
])
</script>

<template>
  <UiDisclosure v-if="descriptions.length" label="Source details" :count="descriptions.length">
    <ul class="space-y-1.5 text-xs text-muted">
      <li v-for="description in descriptions" :key="description" class="break-words">
        {{ description }}
      </li>
    </ul>
  </UiDisclosure>
</template>
