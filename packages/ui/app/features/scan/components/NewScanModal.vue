<script setup lang="ts">
import NewScanForm from '~/features/scan/components/NewScanForm.vue'

const route = useRoute()
const isStatic = useIsStatic()
const { isOpen, prefilledUrl, preset, closeRunScan } = useRunScanModal()

useCloseOnNavigation(() => route.fullPath, () => {
  if (isOpen.value)
    closeRunScan()
})
</script>

<template>
  <UModal v-if="!isStatic" v-model:open="isOpen" title="Run scan" :ui="{ content: 'sm:max-w-lg', body: 'p-4 sm:p-4' }">
    <template #body>
      <NewScanForm
        v-if="isOpen"
        :initial-url="prefilledUrl"
        :preset="preset ?? undefined"
        in-modal
        focused
        @cancel="closeRunScan"
        @started="closeRunScan"
      />
    </template>
  </UModal>
</template>
