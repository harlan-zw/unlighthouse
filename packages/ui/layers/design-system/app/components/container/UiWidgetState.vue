<script setup lang="ts">
import type { UiIcon as UiIconName } from '../../shared/ui-icons'
import type { RunState } from '../../shared/view-state'
import type { WidgetFailure } from '../../shared/widget-failure'
import { computed, onMounted, ref } from 'vue'
import { readFailureCopy } from '../../composables/design-system-config'
import { toWidgetFailure } from '../../shared/widget-failure'

const {
  state,
  status = 'idle',
  error,
  empty,
  skeletonLines = 5,
  skeletonType = 'text',
  emptyIcon = 'inbox',
  emptyTitle = 'No data',
  emptyMessage = 'There is no data to display',
  showLoadingBeforeHydration = false,
  retainContentOnError = false,
} = defineProps<{
  /**
   * The read behind the region, built with `viewState` or `listViewState`.
   * When set, it decides the branch and `status`, `error` and `empty` are
   * ignored. Only an `empty` state shows the empty copy, so a failed read can
   * never say "No data". A `RunState` adds `idle`, for a read that starts on a
   * user action: the `idle` slot renders until the first run.
   */
  state?: RunState<unknown>
  /** The read's lifecycle. Ignored when `state` is set. */
  status?: 'idle' | 'pending' | 'success' | 'error'
  /**
   * The caught value, for classification only. Typed `unknown` on purpose: the
   * template can read no string off it, so a wire message has no route to the
   * screen. Pass the raw query error — wrapping it in `new Error(humanCopy)`
   * throws away the status code this needs and buys nothing.
   */
  error?: unknown
  empty?: boolean
  skeletonLines?: number
  skeletonType?: 'text' | 'bar' | 'circle'
  emptyIcon?: UiIconName
  emptyTitle?: string
  emptyMessage?: string
  /**
   * Render a deterministic loading slot during SSR and hydration. Use only for
   * explicitly client-only reads whose payload cannot resolve before hydration.
   */
  showLoadingBeforeHydration?: boolean
  /** The caller has usable content owned by the current query scope. */
  retainContentOnError?: boolean
}>()

const emit = defineEmits<{
  retry: []
}>()

defineSlots<{
  /**
   * `data` is the answer of a `state` in its `data` branch. It is `unknown`
   * here; read the typed answer from the state you passed.
   */
  default?: (props: { data: unknown }) => unknown
  /** Before the first run of a `RunState`, such as a tool's prompt or examples. */
  idle?: () => unknown
  loading?: () => unknown
  empty?: () => unknown
  error?: (props: { failure: WidgetFailure, retry: () => void }) => unknown
}>()

// Suppress loading skeletons until after hydration so server and client
// render the same branch. Lazy fetches transfer data via the SSR payload,
// making status jump from pending→success between render and hydrate.
const hydrated = ref(false)
onMounted(() => {
  hydrated.value = true
})
// A `state` needs no hydration gate: a read with no answer yet is `loading`
// on the server and on the client, so both render the same branch.
const isIdle = computed(() => state?._tag === 'idle')
const isLoading = computed(() => state
  ? state._tag === 'loading'
  : (showLoadingBeforeHydration || hydrated.value) && (status === 'pending' || status === 'idle'))
// `status` alone decides the branch. It used to also require a truthy `error`,
// which meant a caller that mapped its own failure to `status="error"` without
// threading an error object fell past this branch AND past the empty branch,
// into the default slot: a heading over an empty box. Half the call sites did
// exactly that, so the error object is no longer a gate.
const isError = computed(() => state
  ? state._tag === 'error'
  : status === 'error')
const isEmpty = computed(() => state
  ? state._tag === 'empty'
  : status === 'success' && empty)
const failure = computed(() => toWidgetFailure(state?._tag === 'error'
  ? state.error
  : error))
const data = computed(() => state?._tag === 'data'
  ? state.data
  : undefined)
// A read is in flight while an earlier answer is on screen. The content stays,
// dims, and the region says it is busy; it never flashes to a skeleton.
const isRefreshing = computed(() => state?._tag === 'data' && state.refreshing)
// A refresh failed while an earlier answer is still on screen. The content
// stays and a notice says the refresh failed.
const refreshError = computed(() => state?._tag === 'data' && state.refreshError
  ? state.refreshError
  : null)
const copy = readFailureCopy()
const failureCopy = computed(() => copy.failures[failure.value._tag])
</script>

<template>
  <div data-ui="UiWidgetState" :aria-busy="isLoading || isRefreshing">
    <slot v-if="isIdle" name="idle" />
    <slot v-else-if="isLoading" name="loading">
      <span class="sr-only" role="status" aria-live="polite">Loading…</span>
      <UiSkeleton v-if="skeletonType === 'text'" :lines="skeletonLines" />
      <div v-else-if="skeletonType === 'bar'" class="flex items-end gap-1 h-40">
        <UiSkeleton v-for="i in skeletonLines" :key="i" type="bar" :index="i" />
      </div>
      <UiSkeleton v-else type="circle" :base="skeletonLines" />
    </slot>
    <slot v-else-if="isError" name="error" :failure="failure" :retry="() => emit('retry')">
      <div class="flex flex-col items-center justify-center py-8 px-4 text-center" role="alert">
        <div class="size-10 rounded-xl bg-error/10 flex items-center justify-center mb-3">
          <UiIcon name="caution" class="size-5 text-error" aria-hidden="true" />
        </div>
        <p class="text-sm font-medium text-default mb-1">
          {{ failureCopy.title }}
        </p>
        <p class="text-xs text-muted mb-3 max-w-xs text-balance">
          {{ failureCopy.body }}
        </p>
        <UiButton v-if="failureCopy.retryable" size="xs" purpose="secondary" icon="refresh" @click="emit('retry')">
          {{ copy.retryLabel }}
        </UiButton>
      </div>
    </slot>
    <slot v-else-if="isEmpty" name="empty">
      <UiEmptyState :icon="emptyIcon" :title="emptyTitle" :description="emptyMessage" compact />
    </slot>
    <template v-else>
      <UiRefreshNotice v-if="refreshError" class="mb-3" :error="refreshError" @retry="emit('retry')" />
      <!-- One wrapper in every data state, so a refetch toggles a class and
           never remounts the content. -->
      <div class="relative transition-opacity duration-150" :class="isRefreshing && 'opacity-60'">
        <UiRefreshHairline v-if="isRefreshing" />
        <slot :data="data" />
      </div>
    </template>
    <slot v-if="isError && retainContentOnError" :data="data" />
  </div>
</template>
