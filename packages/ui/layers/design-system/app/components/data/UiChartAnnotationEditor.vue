<script setup lang="ts">
import type { ChartAnnotation } from '../../utils/chartAnnotations'
import { computed, reactive, ref } from 'vue'

export interface ChartAnnotationSavePayload {
  mode: 'create' | 'edit'
  id: string | null
  date: string
  title: string
  note?: string | null
  url?: string | null
}

// Shared quick-add/edit popover for custom chart annotations. Two-field capture
// (day + title) with optional note and link behind a disclosure. Host apps wrap
// this component with their own persistence and permission checks.
const {
  defaultDate,
  disabled = false,
  dense = false,
  pending = false,
  errorMessage = '',
  canWrite = true,
} = defineProps<{
  /** Day prefill for a fresh annotation (defaults to today). */
  defaultDate?: string
  disabled?: boolean
  /** Compact icon-only trigger for a joined h-7 toolbar pill instead of a labelled secondary button. */
  dense?: boolean
  pending?: boolean
  errorMessage?: string
  canWrite?: boolean
}>()

const emit = defineEmits<{
  save: [payload: ChartAnnotationSavePayload]
  delete: [id: string]
  clearError: []
}>()

const open = ref(false)
const mode = ref<'create' | 'edit'>('create')
const editingId = ref<string | null>(null)
const showMore = ref(false)
const confirmingDelete = ref(false)

const state = reactive({
  date: '',
  title: '',
  note: '',
  url: '',
})

function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw)
    return parsed.protocol === 'https:' || parsed.protocol === 'http:'
  }
  catch {
    return false
  }
}

function seed(annotation?: ChartAnnotation) {
  confirmingDelete.value = false
  if (annotation?.id && annotation.editable) {
    mode.value = 'edit'
    editingId.value = annotation.id
    state.date = annotation.x instanceof Date
      ? annotation.x.toISOString().slice(0, 10)
      : String(annotation.x).slice(0, 10)
    state.title = annotation.label
    state.note = annotation.description ?? ''
    state.url = annotation.href ?? ''
    showMore.value = !!(state.note || state.url)
  }
  else {
    mode.value = 'create'
    editingId.value = null
    state.date = defaultDate ?? new Date().toISOString().slice(0, 10)
    state.title = ''
    state.note = ''
    state.url = ''
    showMore.value = false
  }
}

function startCreate() {
  if (!canWrite)
    return
  emit('clearError')
  seed()
  open.value = true
}

function startEdit(annotation: ChartAnnotation) {
  if (!canWrite)
    return
  emit('clearError')
  seed(annotation)
  open.value = true
}

function close() {
  open.value = false
}

defineExpose({ startEdit, startCreate, close })

const urlValid = computed(() => !state.url.trim() || isSafeHttpUrl(state.url.trim()))
const valid = computed(() => !!state.date && !!state.title.trim() && urlValid.value)

function save() {
  if (!canWrite || disabled || !valid.value || pending)
    return
  emit('save', {
    mode: mode.value,
    id: editingId.value,
    date: state.date,
    title: state.title.trim(),
    ...(state.note.trim()
      ? {
          note: state.note.trim(),
        }
      : mode.value === 'edit'
        ? { note: null }
        : {}),
    ...(state.url.trim()
      ? {
          url: state.url.trim(),
        }
      : mode.value === 'edit'
        ? { url: null }
        : {}),
  })
}

function remove() {
  if (!canWrite || disabled || mode.value !== 'edit' || !editingId.value || pending)
    return
  if (!confirmingDelete.value) {
    confirmingDelete.value = true
    return
  }
  emit('delete', editingId.value)
}
</script>

<template>
  <UiPopover v-if="canWrite" v-model:open="open" :content="{ side: 'bottom', align: 'end' }">
    <button
      v-if="dense"
      type="button"
      aria-label="Add annotation"
      :disabled="disabled"
      class="cursor-pointer inline-flex items-center justify-center min-h-11 w-11 sm:min-h-0 sm:h-7 sm:w-7 text-muted hover:text-default transition-colors duration-150 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary disabled:opacity-40 disabled:pointer-events-none"
      @click="startCreate()"
    >
      <UiIcon name="add" class="size-3.5" aria-hidden="true" />
    </button>
    <UiButton
      v-else
      purpose="secondary"
      size="xs"
      icon="add"
      label="Annotation"
      :disabled="disabled"
      class="min-h-11 sm:min-h-0"
      @click="startCreate()"
    />
    <template #panel>
      <form class="w-72 p-3 flex flex-col gap-3" @submit.prevent="save">
        <p class="text-sm font-semibold text-default">
          {{ mode === 'edit' ? 'Edit annotation' : 'Add annotation' }}
        </p>
        <UFormField label="Date" name="date">
          <UiInput v-model="state.date" type="date" size="sm" class="w-full min-h-11 sm:min-h-0" required />
        </UFormField>
        <UFormField label="Title" name="title">
          <UiInput v-model="state.title" size="sm" maxlength="120" placeholder="Shipped v3.2" class="w-full min-h-11 sm:min-h-0" required />
        </UFormField>
        <button
          v-if="!showMore"
          type="button"
          class="min-h-11 sm:min-h-0 text-mini text-muted hover:text-default text-left"
          @click="showMore = true"
        >
          + note or link
        </button>
        <template v-else>
          <UFormField label="Note" name="note">
            <UTextarea v-model="state.note" :rows="2" size="sm" maxlength="1000" class="w-full" />
          </UFormField>
          <UFormField label="Link" name="url" :error="urlValid ? undefined : 'Only http(s) URLs'">
            <UiInput v-model="state.url" size="sm" placeholder="https://…" class="w-full min-h-11 sm:min-h-0" />
          </UFormField>
        </template>
        <UiAlert
          v-if="errorMessage"
          status="error"
          icon="caution"
          :title="errorMessage"
        />
        <div class="flex items-center justify-between gap-2">
          <UiButton
            type="submit"
            purpose="cta"
            size="xs"
            :label="pending ? 'Saving…' : 'Save'"
            :loading="pending"
            :disabled="!valid"
            class="min-h-11 sm:min-h-0"
          />
          <UiButton
            v-if="mode === 'edit'"
            purpose="quiet"
            type="button"
            size="xs"
            :label="confirmingDelete ? 'Really delete?' : 'Delete'"
            class="min-h-11 text-error sm:min-h-0"
            @click="remove"
          />
        </div>
      </form>
    </template>
  </UiPopover>
</template>
