<script setup lang="ts">
import type { UiIcon as UiIconName } from '../../shared/ui-icons'
import { m } from 'motion-v'
import { computed } from 'vue'
import { useEntranceMotion } from '../../composables/useEntranceMotion'
import { entrancePresets } from '../../shared/motion'

const {
  compact,
  wide,
  headingTag,
  animated = true,
} = defineProps<{
  icon: UiIconName
  title: string
  description?: string
  /**
   * Where the data comes from once the feature runs (e.g. "From Search Console,
   * refreshed daily."). Full variant only; ignored when `compact`. Renders as a
   * small dimmed line under the description. First-use anatomy: title sells the
   * value, description says why or how, source names the data, one CTA in the slot.
   */
  source?: string
  compact?: boolean
  /**
   * Widen the default slot for a short setup form. The slot spans the full
   * width up to `max-w-2xl` and its text is left-aligned, so fields do not
   * inherit the centering. The submit CTA stays left-aligned under the last
   * field, where the eye ends after filling the form. Full variant only.
   */
  wide?: boolean
  /**
   * Title element. Full variant defaults to `h3`. Compact defaults to `p`,
   * because most compact states sit inside a card that already has a heading;
   * pass a level when the compact state stands in for a section's content.
   */
  headingTag?: 'h1' | 'h2' | 'h3'
  /** Disable JS entrance motion on SSR-sensitive public routes. */
  animated?: boolean
  /**
   * Opt-in greydient atmosphere for genuine pre-data / front-door empty states
   * (a preset name). Full variant only — leave unset for in-dashboard empties so
   * data surfaces stay silent. Renders behind the content via <UiAtmosphere>.
   */
  atmosphere?: 'front-door' | 'error' | 'ai' | 'preview' | 'share'
}>()

const rootComponent = computed(() => animated ? m.div : 'div')
const titleTag = computed(() => headingTag ?? (compact ? 'p' : 'h3'))
const rootMotion = useEntranceMotion(entrancePresets.fadeUp, () => animated)
</script>

<template>
  <component
    :is="rootComponent"
    data-testid="empty-state"
    :data-ui-surface="compact ? 'well' : undefined"
    :class="compact
      ? 'flex flex-col items-center justify-center h-[220px] rounded-lg border [border-style:var(--ui-empty-border-style)] border-default bg-(--ui-empty-bg)'
      : ['text-center px-4 py-10 sm:py-16 sm:min-h-[400px] flex flex-col items-center justify-center', atmosphere ? 'relative isolate overflow-hidden' : '']"
    v-bind="rootMotion"
  >
    <!-- Compact: inline empty state for cards/lists -->
    <template v-if="compact">
      <UiIcon :name="icon" class="size-8 text-dimmed mb-2" aria-hidden="true" />
      <component :is="titleTag" class="text-sm font-medium text-default text-center px-4">
        {{ title }}
      </component>
      <p v-if="description" class="text-xs text-muted mt-1 max-w-sm text-center px-4">
        {{ description }}
      </p>
      <div v-if="$slots.default" class="mt-3 [&_button]:min-h-11 [&_a]:min-h-11 sm:[&_button]:min-h-0 sm:[&_a]:min-h-0">
        <slot />
      </div>
    </template>

    <!-- Full: centered page-level empty state -->
    <template v-else>
      <!-- z-index:-1 + isolate keeps it behind content without wrapping anything. -->
      <UiAtmosphere v-if="atmosphere" :preset="atmosphere" style="z-index: -1" />
      <div class="inline-flex items-center justify-center size-14 rounded-2xl bg-elevated border border-default mb-4">
        <UiIcon :name="icon" class="size-7 text-muted" aria-hidden="true" />
      </div>
      <component :is="titleTag" class="text-lg font-medium text-default mb-1 max-w-md text-balance">
        {{ title }}
      </component>
      <p v-if="description" class="text-sm text-muted max-w-md mx-auto leading-relaxed text-pretty">
        {{ description }}
      </p>
      <p v-if="source" class="text-xs text-dimmed mt-2 max-w-md mx-auto text-pretty">
        {{ source }}
      </p>
      <div
        class="mt-6 [&_button]:min-h-11 [&_a]:min-h-11 sm:[&_button]:min-h-0 sm:[&_a]:min-h-0"
        :class="wide && 'w-full max-w-2xl text-left'"
      >
        <slot />
      </div>
      <slot name="footer" />
    </template>
  </component>
</template>
