<script setup lang="ts">
import type { useSitesRegistry } from '~/features/sites/registry'
import { originOf } from '~/features/sites/site-url'
import { normalizeSiteUrl } from '~/utils/site-url'

const { registry } = defineProps<{ registry: ReturnType<typeof useSitesRegistry> }>()
const { editing, formOpen, formUrl, formUrlError, formName, formGroup, saving, groupSuggestions, saveSite } = registry

const editingUrlChanged = computed(() => {
  if (!editing.value)
    return false
  const normalized = normalizeSiteUrl(formUrl.value)
  if (!normalized)
    return false
  return originOf(normalized) !== originOf(editing.value.url)
})
</script>

<template>
  <UModal v-model:open="formOpen" :title="editing ? 'Edit site' : 'Add site'" :ui="{ content: 'sm:max-w-md', body: 'p-4 sm:p-4' }">
    <template #body>
      <form id="site-form" class="space-y-4" @submit.prevent="saveSite">
        <UFormField name="site-url" label="URL" required :error="formUrlError || undefined">
          <UiInput id="site-url" v-model="formUrl" name="site-url" type="text" :autofocus="!editing" placeholder="example.com…" autocomplete="url" inputmode="url" enterkeyhint="done" autocapitalize="none" :spellcheck="false" aria-required="true" :aria-invalid="Boolean(formUrlError)" class="w-full font-mono" :ui="{ base: 'min-h-11 lg:min-h-8' }" />
        </UFormField>
        <p v-if="editingUrlChanged" class="text-sm text-warning">
          Changing the URL creates a new site. The old one will remain.
        </p>
        <UFormField name="display-name" label="Display name" hint="optional">
          <UiInput id="display-name" v-model="formName" name="display-name" :autofocus="Boolean(editing)" :placeholder="editing?.name || 'example.com'" autocomplete="organization" class="w-full" :ui="{ base: 'min-h-11 lg:min-h-8' }" />
        </UFormField>
        <UFormField name="site-group" label="Group" hint="optional">
          <UiInput id="site-group" v-model="formGroup" name="site-group" placeholder="Production or staging" autocomplete="off" class="w-full" :ui="{ base: 'min-h-11 lg:min-h-8' }" />
          <div v-if="groupSuggestions.length" class="mt-2 flex flex-wrap gap-2" role="group" aria-label="Existing groups">
            <UiButton
              v-for="g in groupSuggestions"
              :key="g"
              :purpose="formGroup.trim() === g ? 'cta' : 'secondary'"
              size="xs"
              :aria-pressed="formGroup.trim() === g"
              class="min-h-11 sm:min-h-8"
              @click="formGroup = formGroup.trim() === g ? '' : g"
            >
              {{ g }}
            </UiButton>
          </div>
        </UFormField>
      </form>
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UiButton purpose="secondary" size="md" class="min-h-11 sm:min-h-8" @click="formOpen = false">
          Cancel
        </UiButton>
        <UiButton purpose="cta" size="md" type="submit" form="site-form" class="min-h-11 sm:min-h-8" :loading="saving" :disabled="saving" :aria-busy="saving">
          {{ saving ? 'Saving…' : editing ? 'Save site' : 'Add site' }}
        </UiButton>
      </div>
    </template>
  </UModal>
</template>
