<script setup lang="ts">
import { toast } from 'vue-sonner'
import { useScanStore } from '~/stores/scan'

const store = useScanStore()
const confirm = useConfirm()

async function requestCancel() {
  try {
    const confirmed = await confirm({
      title: 'Cancel scan?',
      description: 'This will stop the current scan. Completed results will be preserved.',
      confirmLabel: 'Cancel scan',
      cancelLabel: 'Keep scanning',
      tone: 'danger',
      action: () => store.cancelScan(),
    })
    if (confirmed)
      toast.info('Scan cancelled')
  }
  catch (err) {
    toast.error('Cancel scan failed', { description: `${err instanceof Error
      ? err.message
      : String(err)}. Check the scan host and retry.` })
  }
}

async function handlePause() {
  try {
    await store.pauseScan()
    toast.info('Scan paused')
  }
  catch (err) {
    toast.error('Pause scan failed', { description: `${err instanceof Error
      ? err.message
      : String(err)}. Check the scan host and retry.` })
  }
}

async function handleResume() {
  try {
    await store.resumeScan()
    toast.info('Scan resumed')
  }
  catch (err) {
    toast.error('Resume scan failed', { description: `${err instanceof Error
      ? err.message
      : String(err)}. Check the scan host and retry.` })
  }
}
</script>

<template>
  <div class="flex items-center gap-2">
    <template v-if="store.isActive">
      <UiButton v-if="store.status === 'scanning' && store.pausable" purpose="secondary" size="sm" icon="pause" class="min-h-11 sm:min-h-0" @click="handlePause">
        Pause scan
      </UiButton>

      <UiButton purpose="secondary" size="sm" icon="close" label="Cancel scan" class="min-h-11 sm:min-h-0" @click="requestCancel" />
    </template>

    <UiButton v-if="store.status === 'paused'" purpose="secondary" size="sm" icon="play" class="min-h-11 sm:min-h-0" @click="handleResume">
      Resume scan
    </UiButton>
  </div>
</template>
