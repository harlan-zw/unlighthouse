<script setup lang="ts">
import { computed } from 'vue'
import { readFailureCopy } from '../../composables/design-system-config'
import { toWidgetFailure } from '../../shared/widget-failure'

/**
 * A later read failed while an earlier answer stays on screen. One calm line
 * above the data: the classified failure and, when retrying can help, Retry.
 * It reads no string off the error, so a wire message never reaches the page.
 */
const { error } = defineProps<{
  /** The failed read's caught value, for classification only. */
  error: unknown
}>()

const emit = defineEmits<{
  retry: []
}>()

const copy = readFailureCopy()
const failure = computed(() => copy.failures[toWidgetFailure(error)._tag])
</script>

<template>
  <div
    role="alert"
    data-ui="UiRefreshNotice"
    class="flex items-start gap-2.5 rounded-lg border border-default px-3 py-2"
  >
    <UiIcon name="caution" class="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
    <p class="min-w-0 flex-1 text-sm text-muted">
      <span class="font-medium text-default">{{ failure.title }}.</span> {{ failure.body }}
    </p>
    <UiButton v-if="failure.retryable" purpose="secondary" size="xs" icon="refresh" class="min-h-11 sm:min-h-0" @click="emit('retry')">
      {{ copy.retryLabel }}
    </UiButton>
  </div>
</template>
