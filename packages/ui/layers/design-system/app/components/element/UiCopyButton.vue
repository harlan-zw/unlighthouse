<script setup lang="ts">
import type { UiIcon as UiIconName } from '../../shared/ui-icons'
import { useClipboard } from '@vueuse/core'
import { computed } from 'vue'

/**
 * UiCopyButton: copy one string, then confirm it.
 *
 * The icon turns into a check and a visible label reads "Copied" for two
 * seconds. A polite live region says "Copied" too, so a screen reader hears
 * the result of a press that changes nothing else on the page.
 *
 * Without `label` the button is icon-only, and `ariaLabel` names it. Name it
 * after the thing it copies ("Copy endpoint"), not after the action alone.
 */
defineOptions({ inheritAttrs: false })

const {
  text,
  label,
  ariaLabel = 'Copy',
  copiedLabel = 'Copied',
  purpose = 'quiet',
  size = 'xs',
  block = false,
  disabled = false,
} = defineProps<{
  /** The string the press puts on the clipboard. */
  text: string
  /** Visible label. Omit for an icon-only button. */
  label?: string
  /** Accessible name of an icon-only button. A visible `label` names it otherwise. */
  ariaLabel?: string
  /** Visible label and announcement after a copy. */
  copiedLabel?: string
  purpose?: 'cta' | 'secondary' | 'quiet'
  size?: 'xs' | 'sm' | 'md' | 'lg'
  /** Fill the width of the parent. Labelled buttons only. */
  block?: boolean
  disabled?: boolean
}>()

const emit = defineEmits<{
  /** The copy finished. Use it for telemetry. */
  copied: [text: string]
}>()

const { copy, copied } = useClipboard({ legacy: true, copiedDuring: 2000 })

const icon = computed<UiIconName>(() => copied.value ? 'check' : 'copy')

function onClick(): void {
  // `useClipboard` sets `copied` only when the write lands, and falls back
  // to execCommand with `legacy`. A write that still fails leaves the label
  // on "Copy" and its rejection reaches the global handler.
  void copy(text).then(() => {
    if (copied.value)
      emit('copied', text)
  })
}
</script>

<template>
  <span data-ui="UiCopyButton" class="contents">
    <UiButton
      v-if="label"
      :purpose="purpose"
      :size="size"
      :icon="icon"
      :disabled="disabled"
      :block="block"
      :label="copied ? copiedLabel : label"
      v-bind="$attrs"
      @click="onClick"
    />
    <UiButton
      v-else
      :purpose="purpose"
      :size="size"
      :icon="icon"
      :disabled="disabled"
      :aria-label="ariaLabel"
      v-bind="$attrs"
      class="min-h-11 min-w-11 [@media(pointer:fine)]:min-h-8 [@media(pointer:fine)]:min-w-8"
      @click="onClick"
    />
    <span class="sr-only" role="status" aria-live="polite">{{ copied ? copiedLabel : '' }}</span>
  </span>
</template>
