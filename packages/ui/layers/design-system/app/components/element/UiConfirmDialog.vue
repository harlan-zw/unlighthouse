<script setup lang="ts">
import type { VNodeChild } from 'vue'
import type { ConfirmBodyState, ConfirmFailure, ConfirmResult, ConfirmTone, ConfirmTypedPhrase } from '../../composables/useConfirm'
import { computed, ref, useId, watch } from 'vue'
import { readConfirmCopy } from '../../composables/design-system-config'
import { confirmTypedMatches } from '../../composables/useConfirm'
import { splitTypedLabel } from '../../shared/confirm-copy'

type ConfirmMode
  = | { mode?: 'overlay', action?: () => Promise<unknown>, loading?: never }
    | { mode: 'controlled', action?: never, loading?: boolean }

/**
 * UiConfirmDialog: the one "are you sure" for an action that is hard to undo.
 *
 * Open it through `useConfirm()`, which resolves `true` for the confirm button
 * and `false` for Cancel, Escape, or a click outside. With an `action`, the
 * confirm button runs it and shows its loading state until it settles, and
 * the dialog cannot be dismissed meanwhile. Then the dialog closes; a failed
 * action rejects the `useConfirm()` promise with its error.
 *
 * In controlled mode, bind `v-model:open` and `loading`, and handle
 * `confirm`. The caller owns the mutation, errors, and when to close.
 *
 * The `#body` slot, or the `body` render function from `useConfirm()`, holds
 * rich content under the description, such as a bold Site name.
 *
 * Focus lands on Cancel for a `danger` tone, so Enter on a stray keypress
 * cancels. A `default` tone focuses the confirm button.
 *
 * A `typed` confirmation adds a field: the confirm button works only once the
 * person types the phrase, and focus starts in the field. Under the `Stay`
 * failure, a failed action keeps the dialog open with its message.
 */
const {
  title,
  description,
  confirmLabel,
  confirmDisabled,
  cancelLabel,
  tone = 'danger',
  body,
  mode,
  action,
  loading,
  typed,
  returnFocus,
  failure = { _tag: 'Close' },
} = defineProps<{
  /** A question that names the action and its object: "Disconnect Google?" */
  title: string
  /** The consequence, in one or two short sentences. */
  description?: string
  /** A verb for the action: "Disconnect", "Remove", "Delete". Never "OK". */
  confirmLabel: string
  confirmDisabled?: boolean
  cancelLabel?: string
  tone?: ConfirmTone
  /** Rich content under the description. The `#body` slot wins over it. */
  body?: (state: ConfirmBodyState) => VNodeChild
  /** Asks the person to type a phrase before the confirm button works. */
  typed?: ConfirmTypedPhrase
  /** The control to focus after a caller opens this dialog without a native trigger. */
  returnFocus?: () => HTMLElement | undefined
  /** What a failed `action` does. Default `Close`. */
  failure?: ConfirmFailure
} & ConfirmMode>()

const emit = defineEmits<{
  /** Nuxt UI's overlay resolves the open promise with this result. */
  'close': [result: ConfirmResult]
  /** Tells a controlled caller to run its mutation. */
  'confirm': []
  'after:leave': []
}>()

defineSlots<{
  body?: (props: ConfirmBodyState) => unknown
}>()

const open = defineModel<boolean>('open', { default: false })

const copy = readConfirmCopy()
const typedLabel = splitTypedLabel(copy.typedLabel)
const typedId = useId()
const pending = ref(false)
const busy = computed(() => pending.value || loading === true)
const typedInput = ref('')
const failedError = ref<unknown>(null)
const failedMessage = ref<string | null>(null)
watch(open, (isOpen) => {
  if (!isOpen)
    typedInput.value = ''
})
const canConfirm = computed(() => !confirmDisabled && (!typed || confirmTypedMatches(typed, typedInput.value)))

async function confirm(): Promise<void> {
  if (!canConfirm.value || busy.value)
    return
  if (mode === 'controlled') {
    typedInput.value = ''
    emit('confirm')
    return
  }
  if (!action) {
    emit('close', { _tag: 'Confirmed' })
    return
  }
  pending.value = true
  // Promise.resolve().then() turns a synchronous throw into a rejection, so
  // the dialog always leaves its loading state.
  const result = await Promise.resolve().then(action).then(
    (): ConfirmResult => ({ _tag: 'Confirmed' }),
    (error: unknown): ConfirmResult => ({ _tag: 'ActionFailed', error }),
  )
  pending.value = false
  if (result._tag === 'ActionFailed' && failure._tag === 'Stay') {
    failedError.value = result.error
    failedMessage.value = failure.message(result.error)
    return
  }
  emit('close', result)
}

function cancel(): void {
  if (mode === 'controlled') {
    open.value = false
    return
  }
  emit('close', { _tag: 'Cancelled' })
}

function Body() {
  return body?.({ error: failedError.value })
}

// Reka focuses the first focusable element unless this handler moves focus.
// Pick the button by tone instead of trusting the DOM order.
function onOpenAutoFocus(event: Event): void {
  const root = event.target instanceof HTMLElement
    ? event.target
    : null
  const focus = typed
    ? 'typed'
    : tone === 'danger'
      ? 'cancel'
      : 'confirm'
  const marked = root?.querySelector<HTMLElement>(`[data-confirm-focus="${focus}"]`)
  // The typed field's mark may land on the input's wrapper.
  const target = marked && focus === 'typed' && !(marked instanceof HTMLInputElement)
    ? marked.querySelector('input')
    : marked
  if (!target)
    return
  event.preventDefault()
  target.focus()
}

function onCloseAutoFocus(event: Event): void {
  const target = returnFocus?.()
  if (target?.isConnected) {
    event.preventDefault()
    target.focus()
  }
}
</script>

<template>
  <UModal
    v-model:open="open"
    :title="title"
    :description="description"
    :close="false"
    :dismissible="!busy"
    :content="{ onOpenAutoFocus, onCloseAutoFocus }"
    :ui="{ content: 'sm:max-w-md', description: 'text-pretty' }"
    @after:leave="emit('after:leave')"
  >
    <!-- The title slot keeps Nuxt UI's DialogTitle, so the dialog stays named
         by its question. The icon is decoration. -->
    <template #title>
      <span class="inline-flex items-center gap-2">
        <UiIcon v-if="tone === 'danger'" name="warning" class="size-4 shrink-0 text-error" aria-hidden="true" />
        {{ title }}
      </span>
    </template>
    <template v-if="$slots.body || body || typed || failedMessage" #body>
      <div class="space-y-4">
        <slot name="body" :error="failedError">
          <Body />
        </slot>
        <UiAlert v-if="failedMessage" role="alert" status="error" :title="failedMessage" :animated="false" />
        <form v-if="typed" class="space-y-1.5" @submit.prevent="confirm">
          <label :for="typedId" class="block text-sm font-medium text-default">
            {{ typedLabel.before }}<code class="rounded bg-elevated px-1.5 py-0.5 font-mono text-xs text-highlighted ring-1 ring-default">{{ typed.phrase }}</code>{{ typedLabel.after }}
          </label>
          <UiInput
            :id="typedId"
            v-model="typedInput"
            data-confirm-focus="typed"
            name="confirm-phrase"
            autocomplete="off"
            spellcheck="false"
            class="w-full"
            :disabled="busy"
          />
        </form>
      </div>
    </template>
    <template #footer>
      <div class="flex w-full flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <UiButton
          purpose="quiet"
          class="min-h-11 sm:min-h-0"
          data-confirm-focus="cancel"
          :label="cancelLabel ?? copy.cancel"
          :disabled="busy"
          @click="cancel"
        />
        <UiButton
          :purpose="tone === 'danger' ? 'danger' : 'cta'"
          class="min-h-11 sm:min-h-0"
          data-confirm-focus="confirm"
          :label="confirmLabel"
          :loading="busy"
          :disabled="!canConfirm"
          @click="confirm"
        />
      </div>
    </template>
  </UModal>
</template>
