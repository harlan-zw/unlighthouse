<script setup lang="ts" generic="T extends string | number = string">
import { useReducedMotion } from 'motion-v'
import { ToggleGroupItem, ToggleGroupRoot } from 'reka-ui'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue'

export interface TogglePillOption<T extends string | number = string> {
  value: T
  label: string
  icon?: string
  disabled?: boolean
  tooltip?: string
}

const { options, label, size = 'sm', block = false, iconOnly = false } = defineProps<{
  options: TogglePillOption<T>[]
  /** Accessible name for the segmented control (screen-reader only). */
  label?: string
  /** Toolbar parity (`sm`, 32px desktop) or compact card header (`xs`, 26px desktop). */
  size?: 'sm' | 'xs'
  /** Stretch across the container with equal-width segments (e.g. billing cycle pickers). */
  block?: boolean
  /** Render icons only while keeping `label` as the accessible name and tooltip text. */
  iconOnly?: boolean
}>()

const modelValue = defineModel<T>({ required: true })

// reka ToggleGroup (type=single) round-trips the value through a DOM attr, so
// it always emits a string; map back to the original option so a numeric `T`
// keeps its type. `null`/deselect is swallowed — this is a required single-select.
function onUpdate(value: unknown) {
  if (typeof value !== 'string')
    return
  const match = options.find(o => String(o.value) === value)
  if (match)
    modelValue.value = match.value
}

const rootRef = useTemplateRef<{ $el?: HTMLElement } | HTMLElement>('rootRef')
const reduced = useReducedMotion()
const thumbRect = ref<{ left: number, width: number } | null>(null)
const animateThumb = ref(false)
let resizeObserver: ResizeObserver | undefined
let unmounted = false

function resolveRootEl(): HTMLElement | null {
  const raw = rootRef.value
  if (!raw)
    return null
  if (raw instanceof HTMLElement)
    return raw
  return raw.$el instanceof HTMLElement
    ? raw.$el
    : null
}

function syncThumb(animate: boolean) {
  const root = resolveRootEl()
  if (!root)
    return
  // Query our own data-toggle-active marker instead of data-state="on":
  // Reka TooltipTrigger as-child overwrites data-state with "closed"/"delayed-open".
  const active = root.querySelector<HTMLElement>('[data-toggle-active]')
  if (!active || root.offsetWidth <= 0 || active.offsetWidth <= 0) {
    thumbRect.value = null
    return
  }
  const rootRect = root.getBoundingClientRect()
  const activeRect = active.getBoundingClientRect()
  const scaleX = rootRect.width / root.offsetWidth
  if (scaleX <= 0 || activeRect.width <= 0) {
    thumbRect.value = null
    return
  }
  animateThumb.value = animate && !reduced.value && thumbRect.value !== null
  thumbRect.value = {
    left: (activeRect.left - rootRect.left) / scaleX + root.scrollLeft - root.clientLeft,
    width: activeRect.width / scaleX,
  }
}

onMounted(() => {
  const root = resolveRootEl()
  if (!root)
    return
  syncThumb(false)
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(() => syncThumb(false))
    resizeObserver.observe(root)
  }
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    void document.fonts.ready.then(() => {
      if (!unmounted)
        syncThumb(false)
    })
  }
})

onBeforeUnmount(() => {
  unmounted = true
  resizeObserver?.disconnect()
})

watch(modelValue, () => {
  void nextTick(() => syncThumb(true))
})

watch([
  () => options.map(o => `${o.value}:${o.label}:${o.icon ?? ''}`).join('|'),
  () => size,
  () => block,
  () => iconOnly,
], () => {
  void nextTick(() => syncThumb(false))
})

const hasMeasuredThumb = computed(() => thumbRect.value !== null)
const thumbStyle = computed(() => {
  if (!thumbRect.value)
    return undefined
  return {
    width: `${thumbRect.value.width}px`,
    transform: `translateX(${thumbRect.value.left}px)`,
  }
})

const rootClass = computed(() => [
  block ? 'grid w-full auto-cols-fr grid-flow-col' : 'flex w-fit items-center',
  size === 'xs'
    ? 'p-0.5 rounded-[7px]'
    : 'p-[3px] rounded-lg',
])

const thumbRadiusClass = computed(() =>
  size === 'xs'
    ? 'top-0.5 bottom-0.5 rounded-[5px]'
    : 'top-[3px] bottom-[3px] rounded-[6px]',
)

// Canonical segmented-control proportions match UiButton toolbar rhythm:
// 26px inner tile inside a 32px recessed well (`sm`), or 22px inside 26px (`xs`).
// Mobile keeps an exact 44px outer touch height (`38px + 6px` well padding for `sm`,
// `40px + 4px` for `xs`), aligning cleanly with `min-h-11` toolbar buttons.
const itemSizeClass = computed(() => {
  if (block) {
    if (iconOnly) {
      return size === 'xs'
        ? 'w-full min-w-0 h-[40px] sm:h-[22px] rounded-[5px]'
        : 'w-full min-w-0 h-[38px] sm:h-[26px] rounded-[6px]'
    }
    return size === 'xs'
      ? 'w-full min-w-0 min-h-[40px] sm:min-h-[22px] px-2 py-0.5 gap-1 text-[11.5px] leading-tight text-center rounded-[5px]'
      : 'w-full min-w-0 min-h-[38px] sm:min-h-[26px] px-2.5 py-1 gap-1.5 text-xs leading-tight text-center rounded-[6px]'
  }
  if (iconOnly) {
    return size === 'xs'
      ? 'shrink-0 whitespace-nowrap h-[40px] min-w-[40px] sm:h-[22px] sm:w-[22px] sm:min-w-0 rounded-[5px]'
      : 'shrink-0 whitespace-nowrap h-[38px] min-w-[38px] sm:h-[26px] sm:w-[26px] sm:min-w-0 rounded-[6px]'
  }
  return size === 'xs'
    ? 'shrink-0 whitespace-nowrap h-[40px] min-w-[40px] sm:h-[22px] sm:min-w-auto px-2 gap-1 text-[11.5px] rounded-[5px]'
    : 'shrink-0 whitespace-nowrap h-[38px] min-w-[38px] sm:h-[26px] sm:min-w-auto px-2.5 gap-1.5 text-xs rounded-[6px]'
})

const activeTileSurface = 'bg-[var(--ui-segmented-active-bg,var(--ui-bg))] dark:bg-[var(--ui-segmented-active-bg,var(--ui-bg-elevated))] ring-1 ring-default/80 dark:ring-accented/75 shadow-[0_1px_2px_rgba(15,14,24,0.08)] dark:shadow-[0_1px_2px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.07)]'
</script>

<template>
  <ToggleGroupRoot
    ref="rootRef"
    :model-value="String(modelValue)"
    type="single"
    :aria-label="label"
    class="ui-toggle-pill relative isolate bg-[var(--ui-segmented-track-bg,color-mix(in_oklab,var(--ui-bg-elevated)_85%,transparent))] dark:bg-[var(--ui-segmented-track-bg,color-mix(in_oklab,var(--ui-bg)_82%,black))] ring-1 ring-inset ring-default/80 dark:ring-default shadow-[inset_0_1px_1px_rgba(15,14,24,0.04)] dark:shadow-[inset_0_1px_2px_rgba(0,0,0,0.35)]"
    :class="rootClass"
    @update:model-value="onUpdate"
  >
    <span
      v-if="hasMeasuredThumb"
      aria-hidden="true"
      data-toggle-thumb
      class="ui-toggle-pill__thumb pointer-events-none absolute left-0 z-0"
      :class="[
        thumbRadiusClass,
        activeTileSurface,
        animateThumb ? 'ui-toggle-pill__thumb--animate' : '',
      ]"
      :style="thumbStyle"
    />
    <template v-for="opt in options" :key="String(opt.value)">
      <UiTooltip
        v-if="opt.tooltip || (iconOnly && opt.icon)"
        :text="opt.tooltip ?? opt.label"
        :delay-duration="200"
        :trigger-as="opt.disabled ? 'span' : 'child'"
      >
        <ToggleGroupItem
          :value="String(opt.value)"
          :disabled="opt.disabled"
          :aria-label="opt.label"
          :data-toggle-active="modelValue === opt.value ? '' : undefined"
          class="relative z-10 flex items-center justify-center font-medium transition-colors duration-150 outline-none focus-visible:ring-2 focus-visible:ring-primary cursor-pointer data-disabled:text-dimmed/60 data-disabled:cursor-not-allowed"
          :class="[
            itemSizeClass,
            modelValue === opt.value
              ? ['text-highlighted', !hasMeasuredThumb && activeTileSurface]
              : 'text-muted hover:text-default',
          ]"
        >
          <UiIcon v-if="opt.icon" :name="opt.icon" class="size-3.5 shrink-0" aria-hidden="true" />
          <span v-if="!iconOnly || !opt.icon" :data-toolbar-label="opt.icon ? '' : undefined">{{ opt.label }}</span>
        </ToggleGroupItem>
      </UiTooltip>
      <ToggleGroupItem
        v-else
        :value="String(opt.value)"
        :disabled="opt.disabled"
        :aria-label="opt.label"
        :data-toggle-active="modelValue === opt.value ? '' : undefined"
        class="relative z-10 flex items-center justify-center font-medium transition-colors duration-150 outline-none focus-visible:ring-2 focus-visible:ring-primary cursor-pointer data-disabled:text-dimmed/60 data-disabled:cursor-not-allowed"
        :class="[
          itemSizeClass,
          modelValue === opt.value
            ? ['text-highlighted', !hasMeasuredThumb && activeTileSurface]
            : 'text-muted hover:text-default',
        ]"
      >
        <UiIcon v-if="opt.icon" :name="opt.icon" class="size-3.5 shrink-0" aria-hidden="true" />
        <span v-if="!iconOnly || !opt.icon" :data-toolbar-label="opt.icon ? '' : undefined">{{ opt.label }}</span>
      </ToggleGroupItem>
    </template>
  </ToggleGroupRoot>
</template>

<style scoped>
.ui-toggle-pill__thumb--animate {
  transition:
    transform 240ms cubic-bezier(0.22, 1.12, 0.36, 1),
    width 240ms cubic-bezier(0.22, 1.12, 0.36, 1);
}

@media (prefers-reduced-motion: reduce) {
  .ui-toggle-pill__thumb--animate {
    transition: none;
  }
}
</style>
