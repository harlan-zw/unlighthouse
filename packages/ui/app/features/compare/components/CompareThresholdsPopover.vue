<script setup lang="ts">
import type { ThresholdPresetKey } from '~/features/compare/presentation'
import CategorySpark from '~/components/CategorySpark.vue'
import {
  ADVANCED_TIMING_THRESHOLD_KEYS,
  THRESHOLD_PLACEHOLDERS,
} from '~/features/compare/presentation'

const props = defineProps<{
  draftThresholds: Record<string, string>
  activeThresholdCount: number
  activeThresholdPreset: ThresholdPresetKey | null
  canApply: boolean
}>()

const emit = defineEmits<{
  applyPreset: [preset: ThresholdPresetKey]
  applyDraft: []
  reset: []
  syncDraft: []
  updateField: [key: string, value: string]
}>()

const open = ref(false)
const advancedOpen = ref(
  ADVANCED_TIMING_THRESHOLD_KEYS.some(key => Boolean(props.draftThresholds[key]?.trim())),
)

watch(open, (isOpen) => {
  if (isOpen) {
    emit('syncDraft')
    if (ADVANCED_TIMING_THRESHOLD_KEYS.some(key => Boolean(props.draftThresholds[key]?.trim())))
      advancedOpen.value = true
  }
})

const THRESHOLD_PRESET_OPTIONS = [
  { value: 'strict' as const, label: 'Strict' },
  { value: 'standard' as const, label: 'Standard' },
  { value: 'relaxed' as const, label: 'Relaxed' },
]

function onSelectPreset(value: string) {
  if (value === 'strict' || value === 'standard' || value === 'relaxed')
    emit('applyPreset', value)
}

const CATEGORY_FIELDS = [
  { key: 'performance', label: 'Performance' },
  { key: 'accessibility', label: 'Accessibility' },
  { key: 'seo', label: 'SEO' },
  { key: 'best-practices', label: 'Best Practices' },
  { key: 'agentic-browsing', label: 'Agentic' },
] as const

const CWV_FIELDS = [
  { key: 'lcp', label: 'LCP (ms)' },
  { key: 'cls', label: 'CLS' },
  { key: 'inp', label: 'INP (ms)' },
] as const

const ADVANCED_TIMING_FIELDS = [
  { key: 'fcp', label: 'FCP (ms)' },
  { key: 'tbt', label: 'TBT (ms)' },
  { key: 'ttfb', label: 'TTFB (ms)' },
  { key: 'si', label: 'SI (ms)' },
] as const

function setField(key: string, value: string | number | null | undefined) {
  emit('updateField', key, value == null
    ? ''
    : String(value))
}

function handleApply(close?: () => void) {
  emit('applyDraft')
  close?.()
}

function handleReset(close?: () => void) {
  emit('reset')
  close?.()
}
</script>

<template>
  <UiPopover v-model:open="open">
    <UiButton purpose="secondary" size="sm" icon="sliders" class="min-h-11 sm:min-h-8">
      Thresholds
      <UiChip
        v-if="activeThresholdCount"
        purpose="accent"
        size="xs"
        tabular
        class="ml-1"
      >
        {{ activeThresholdCount }}
      </UiChip>
    </UiButton>

    <template #panel="{ close }">
      <form
        class="w-[min(24rem,calc(100vw-2rem))] max-h-[80dvh] overflow-y-auto space-y-3 p-4"
        @submit.prevent="handleApply(close)"
      >
        <div class="flex items-start justify-between gap-2">
          <div>
            <h2 class="text-sm font-semibold text-default">
              Regression thresholds
            </h2>
            <p class="text-xs text-muted">
              Blank fields use CI defaults. Deltas within a threshold stay muted.
            </p>
          </div>
          <UiButton
            v-if="activeThresholdCount"
            type="button"
            purpose="quiet"
            size="xs"
            @click="handleReset(close)"
          >
            Reset
          </UiButton>
        </div>

        <UiTogglePill
          :model-value="activeThresholdPreset ?? ''"
          size="xs"
          label="Threshold presets"
          :options="THRESHOLD_PRESET_OPTIONS"
          @update:model-value="onSelectPreset"
        />

        <UiAlert status="warning" icon="info" :animated="false">
          Performance metrics can vary between parallel single-sample runs. Run with <code class="code-inline text-xs">--samples 3</code> for stability.
        </UiAlert>

        <div class="space-y-3 text-xs">
          <div>
            <div class="text-label mb-1.5 text-muted">
              Category scores (0 to 100 points)
            </div>
            <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label v-for="field in CATEGORY_FIELDS" :key="field.key" class="space-y-1">
                <span class="flex items-center gap-1.5 text-muted">
                  <CategorySpark :category="field.key" :size="13" />
                  <span>{{ field.label }}</span>
                </span>
                <UiInput
                  :model-value="draftThresholds[field.key]"
                  :name="`threshold-${field.key}`"
                  type="number"
                  inputmode="decimal"
                  min="0"
                  max="100"
                  step="any"
                  autocomplete="off"
                  :placeholder="THRESHOLD_PLACEHOLDERS[field.key]"
                  size="xs"
                  class="min-h-11 w-full sm:min-h-8"
                  @update:model-value="v => setField(field.key, v)"
                />
              </label>
            </div>
          </div>

          <div>
            <div class="text-label mb-1.5 text-muted">
              Core Web Vitals
            </div>
            <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label v-for="field in CWV_FIELDS" :key="field.key" class="space-y-1">
                <span class="text-muted">{{ field.label }}</span>
                <UiInput
                  :model-value="draftThresholds[field.key]"
                  :name="`threshold-${field.key}`"
                  type="number"
                  inputmode="decimal"
                  min="0"
                  step="any"
                  autocomplete="off"
                  :placeholder="THRESHOLD_PLACEHOLDERS[field.key]"
                  size="xs"
                  class="min-h-11 w-full sm:min-h-8"
                  @update:model-value="v => setField(field.key, v)"
                />
              </label>
            </div>
          </div>

          <div class="border-t border-default pt-2">
            <UiDisclosure v-model:open="advancedOpen" label="Advanced timing thresholds" :count="ADVANCED_TIMING_FIELDS.length">
              <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <label v-for="field in ADVANCED_TIMING_FIELDS" :key="field.key" class="space-y-1">
                  <span class="text-muted">{{ field.label }}</span>
                  <UiInput
                    :model-value="draftThresholds[field.key]"
                    :name="`threshold-${field.key}`"
                    type="number"
                    inputmode="decimal"
                    min="0"
                    step="any"
                    autocomplete="off"
                    :placeholder="THRESHOLD_PLACEHOLDERS[field.key]"
                    size="xs"
                    class="min-h-11 w-full sm:min-h-8"
                    @update:model-value="v => setField(field.key, v)"
                  />
                </label>
              </div>
            </UiDisclosure>
          </div>
        </div>

        <UiButton
          type="submit"
          purpose="cta"
          size="sm"
          block
          :disabled="!canApply"
        >
          Apply thresholds
        </UiButton>
      </form>
    </template>
  </UiPopover>
</template>
