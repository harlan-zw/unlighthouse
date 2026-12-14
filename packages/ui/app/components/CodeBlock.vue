<script setup lang="ts">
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

const text = computed(() => code == null
  ? ''
  : String(code))

const blockClass = computed(() => attrs.class)
const preAttrs = computed(() => {
  const { class: _class, ...rest } = attrs
  return rest
})
</script>

<template>
  <code
    v-if="inline"
    v-bind="$attrs"
    class="code-inline break-all"
  ><slot>{{ text }}</slot></code>
  <div v-else class="group relative" :class="blockClass">
    <pre
      v-bind="preAttrs"
      class="font-mono text-xs overflow-auto rounded-md border border-default bg-(--ui-input-bg) text-muted"
      :class="[
        dense ? 'p-1' : 'p-3',
        copyable && text ? (dense ? 'pr-8' : 'pr-12') : '',
        wrap ? 'whitespace-pre-wrap break-all' : 'whitespace-pre',
      ]"
      :style="{ maxHeight }"
    ><slot>{{ text }}</slot></pre>
    <div v-if="copyable && text" class="absolute top-2 right-2">
      <UiCopyButton
        :text="text"
        purpose="quiet"
        size="xs"
        aria-label="Copy code"
        class="opacity-75 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
        @copied="() => toast.success('Copied to clipboard')"
      />
    </div>
  </div>
</template>
