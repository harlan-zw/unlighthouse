<script setup lang="ts">
import { useTimeoutFn } from '@vueuse/core'
import { toast } from 'vue-sonner'

defineOptions({ inheritAttrs: false })

const {
  code = '',
  inline = false,
  dense = false,
  wrap = true,
  maxHeight = '32rem',
  copyable = true,
} = defineProps<{
  code?: string | number | null
  inline?: boolean
  dense?: boolean
  wrap?: boolean
  maxHeight?: string
  copyable?: boolean
}>()

const attrs = useAttrs()
const preRef = useTemplateRef<HTMLPreElement>('preRef')
const copied = ref(false)
const { start: resetCopied } = useTimeoutFn(() => {
  copied.value = false
}, 1500, { immediate: false })

const text = computed(() => code == null
  ? ''
  : String(code))

const blockClass = computed(() => attrs.class)
const preAttrs = computed(() => {
  const { class: _class, ...rest } = attrs
  return rest
})

async function copyCode() {
  const value = text.value || preRef.value?.textContent || ''
  if (!value)
    return
  if (!navigator.clipboard) {
    toast.error('Could not copy. Select the text and copy it manually.')
    return
  }
  await navigator.clipboard.writeText(value)
    .then(() => {
      copied.value = true
      resetCopied()
      toast.success('Copied to clipboard')
    })
    .catch(() => {
      toast.error('Could not copy. Select the text and copy it manually.')
    })
}
</script>

<template>
  <code
    v-if="inline"
    v-bind="$attrs"
    class="code-inline break-all"
  ><slot>{{ text }}</slot></code>
  <div v-else class="group relative" :class="blockClass">
    <pre
      ref="preRef"
      v-bind="preAttrs"
      class="font-mono text-xs overflow-auto rounded bg-elevated text-muted"
      :class="[
        dense ? 'p-1' : 'p-3',
        copyable && text ? (dense ? 'pr-8' : 'pr-10') : '',
        wrap ? 'whitespace-pre-wrap break-all' : 'whitespace-pre',
      ]"
      :style="{ maxHeight }"
    ><slot>{{ text }}</slot></pre>
    <div v-if="copyable && text" class="absolute top-1.5 right-1.5">
      <UiButton
        purpose="quiet"
        size="xs"
        :icon="copied ? 'check' : 'copy'"
        class="opacity-75 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
        :aria-label="copied ? 'Copied' : 'Copy code'"
        @click="copyCode"
      />
    </div>
  </div>
</template>
