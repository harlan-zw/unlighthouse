<script setup lang="ts" generic="T extends ArrayOrNested<SelectItem> = ArrayOrNested<SelectItem>, VK extends GetItemKeys<T> = 'value', M extends boolean = false">
import type { ArrayOrNested, GetItemKeys, SelectEmits, SelectItem, SelectProps } from '@nuxt/ui'
import { computed } from 'vue'

/**
 * UiSelect — thin wrapper around Nuxt UI v4's USelect, the single and multi
 * select. With `searchable` it renders `USelectMenu` instead: the same items
 * and model, plus a search box, for long lists such as countries. Other
 * overlay menus (`USelectMenu` used as a command list, `UDropdownMenu`) stay
 * raw per the overlay-chrome rule.
 *
 * Tokens (radius, ring, full-width) are already centralized in
 * `app.config.ts`'s `ui.select` — this component isn't a re-theme, it's the
 * single legal entry point (raw `<USelect>` is ESLint-banned via
 * `eslint/selectors.ts`) so a future behavioral change lands in one file
 * instead of another repo-wide sweep. Every prop, emit, and slot passes
 * straight through unchanged.
 */

defineOptions({ inheritAttrs: false })

const props = withDefaults(defineProps<Props & {
  /** Render the overlay menu with a search box, for long lists. */
  searchable?: boolean
  /** Placeholder for the search box when `searchable`. */
  searchPlaceholder?: string
}>(), {
  // Preserve the underlying select's default chevron when trailing is omitted.
  trailing: undefined,
})
const emit = defineEmits<Omit<SelectEmits<T, VK, M>, 'update:modelValue'> & { 'update:modelValue': [value: ModelValue] }>()
/**
 * `open`, `defaultOpen` and `portal` are omitted deliberately, and dropping any
 * of them from this list breaks every select in the app.
 *
 * `defineProps<T>()` compiles a bare `boolean` prop into a runtime prop with no
 * default, and Vue resolves an ABSENT boolean prop to `false` rather than
 * `undefined`. `{ ...props }` below then hands `<USelect>` a real, enumerable
 * `open: false` — indistinguishable from a caller writing `:open="false"`.
 * Reka's `SelectRoot` reads that as controlled state and pins the listbox
 * permanently closed: the trigger still emits `update:open`, nothing consumes
 * it, and the menu never renders. Nuxt UI ships `useComponentProps()` to dodge
 * exactly this footgun by inspecting the raw vnode props, and the spread
 * defeats it. `portal` suffers the same forced `false`, which un-teleports the
 * listbox and risks clipping inside scroll-constrained containers.
 *
 * No caller passes any of the three, so omitting them costs nothing.
 */
type Props = Omit<SelectProps<T, VK, M>, 'defaultValue' | 'modelModifiers' | 'open' | 'defaultOpen' | 'portal'>
/**
 * The value USelect emits is always a picked item, so the model never emits
 * `undefined` and a caller may v-model a ref that never holds it. The type is
 * read from SelectProps, not rebuilt from Nuxt UI's private ExcludeItem
 * generic. Inside this generic component TypeScript 7.1 cannot prove that
 * USelect's own emitted type matches it, so `updateModel` takes the value
 * untyped and the caller-facing emit carries the type.
 */
type ModelValue = NonNullable<SelectProps<T, VK, M>['modelValue']>

// The mode props are this wrapper's own; neither select receives them. Only the
// props UiSelect declares are forwarded, so USelectMenu's own `true` defaults
// (`searchInput`, `portal`, the search-term resets) are never forced off.
const forwarded = computed(() => {
  const { searchable: _searchable, searchPlaceholder: _searchPlaceholder, ...rest } = props
  return rest
})
// The menu takes the same items, keys and model as USelect. Its prop types are
// declared apart from USelect's, so the shared subset is passed untyped here;
// the caller-facing props stay typed by SelectProps.
const menuProps = computed(() => forwarded.value as Record<string, unknown>)
const searchInput = computed(() => props.searchPlaceholder
  ? { placeholder: props.searchPlaceholder }
  : true)

function updateModel(value: unknown) {
  emit('update:modelValue', value as ModelValue)
}
</script>

<template>
  <USelectMenu
    v-if="searchable"
    v-bind="{ ...menuProps, ...$attrs }"
    :search-input="searchInput"
    @update:model-value="updateModel"
    @blur="emit('blur', $event)"
    @change="emit('change', $event)"
    @focus="emit('focus', $event)"
  >
    <template v-for="(_, name) in ($slots as Record<string, unknown>)" #[name]="slotProps" :key="name">
      <slot :name="name" v-bind="slotProps || {}" />
    </template>
  </USelectMenu>
  <!-- @vue-generic {T, VK, M} -->
  <USelect
    v-else
    v-bind="{ ...forwarded, ...$attrs }"
    @update:model-value="updateModel"
    @blur="emit('blur', $event)"
    @change="emit('change', $event)"
    @focus="emit('focus', $event)"
  >
    <template v-for="(_, name) in ($slots as Record<string, unknown>)" #[name]="slotProps" :key="name">
      <slot :name="name" v-bind="slotProps || {}" />
    </template>
  </USelect>
</template>
