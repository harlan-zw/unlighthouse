<script setup lang="ts">
import type { UiIcon } from '../../shared/ui-icons'
import { computed } from 'vue'
import { resolveUiIcon } from '../../shared/ui-icons'

/**
 * UiIcon — the icon primitive. A thin, typed wrapper over Nuxt UI's `<UIcon>`.
 */
const props = defineProps<{ name?: UiIcon }>()
const resolvedName = computed(() => resolveUiIcon(props.name))
</script>

<template>
  <UIcon :name="resolvedName" aria-hidden="true" focusable="false" />
</template>
