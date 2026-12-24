<script setup lang="ts">
import { normalizeSiteUrl } from '~/utils/site-url'

// The one primary action on the home screen: type a URL, run a scan.
const { loading = false, size = 'lg' } = defineProps<{
  loading?: boolean
  size?: 'md' | 'lg'
}>()
const emit = defineEmits<{ submit: [url: string] }>()
const url = defineModel<string>({ required: true })

const inputId = useId()
const errorId = `${inputId}-error`
const invalid = ref(false)
watch(url, () => {
  invalid.value = false
})

function onSubmit() {
  const normalized = normalizeSiteUrl(url.value)
  if (!normalized) {
    invalid.value = true
    document.getElementById(inputId)?.focus()
    return
  }
  emit('submit', normalized)
}
</script>

<template>
  <form novalidate @submit.prevent="onSubmit">
    <label :for="inputId" class="sr-only">Site URL</label>
    <div
      class="flex items-center gap-2 rounded-full border-[1.5px] bg-(--ui-input-bg) pr-2 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-(--ui-text-highlighted)"
      :class="[
        size === 'lg' ? 'min-h-16 pl-6' : 'min-h-14 pl-5',
        invalid ? 'border-error' : 'border-(--ui-text-highlighted)',
      ]"
    >
      <input
        :id="inputId"
        v-model="url"
        type="text"
        name="site-url"
        placeholder="example.com"
        autocomplete="url"
        inputmode="url"
        enterkeyhint="go"
        autocapitalize="none"
        spellcheck="false"
        :aria-invalid="invalid"
        :aria-describedby="invalid ? errorId : undefined"
        class="min-w-0 flex-1 self-stretch bg-transparent font-mono text-base text-highlighted outline-none placeholder:text-muted"
      >
      <UiButton
        type="submit"
        purpose="cta"
        intensity="subtle"
        size="lg"
        class="min-h-11 px-5"
        :class="size === 'lg' ? 'sm:min-h-12' : ''"
        :loading="loading"
        :disabled="loading"
      >
        Run scan
      </UiButton>
    </div>
    <p v-if="invalid" :id="errorId" class="mt-2 pl-6 text-sm text-error" role="alert">
      Enter a valid web address, such as example.com.
    </p>
  </form>
</template>
