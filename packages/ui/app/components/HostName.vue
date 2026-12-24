<script setup lang="ts">
// A host that wraps after a dot or hyphen, and mid-label only as a last resort.
const { host } = defineProps<{ host: string }>()
const parts = computed(() => host.split(/(?<=[.-])/))
</script>

<template>
  <span class="[overflow-wrap:anywhere]"><template v-for="(part, index) in parts" :key="index"><wbr v-if="index">{{ part }}</template></span>
</template>
