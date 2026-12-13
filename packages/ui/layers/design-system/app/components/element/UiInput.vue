<script setup lang="ts" generic="T extends InputValue = InputValue">
import type { InputEmits, InputProps, InputValue } from '@nuxt/ui'
import { computed } from 'vue'

/**
 * UiInput — thin wrapper around Nuxt UI v4's UInput.
 *
 * Tokens (radius, ring, background) are already centralized in
 * `app.config.ts`'s `ui.input` — this component isn't a re-theme, it's the
 * single legal entry point for `<input>`-style fields (raw `<UInput>` is
 * ESLint-banned via `eslint/selectors.ts`) so a future behavioral change
 * lands in one file instead of another repo-wide sweep. Every prop, emit,
 * and slot passes straight through unchanged.
 */

defineOptions({ inheritAttrs: false })

const props = defineProps<Props>()
const emit = defineEmits<InputEmits<T>>()
type Props = Omit<InputProps<T>, 'defaultValue'>

// Nuxt UI v4's `UInput` renders `props.icon` inside an empty `#trailing` slot
// fallback whenever `trailingIcon` is unset (producing duplicate leading +
// trailing icons on searchable inputs with conditional clear buttons).
// Normalize `icon` to `leadingIcon` unless the caller asked for a trailing icon.
const forwardedProps = computed(() => {
  const { icon, leadingIcon, ...rest } = props
  if (icon && !props.trailing && !leadingIcon)
    return { ...rest, leadingIcon: icon }
  return props
})
</script>

<template>
  <!-- @vue-generic {T, NonNullable<InputProps<T>['modelModifiers']>} -->
  <UInput
    v-bind="{ ...forwardedProps, ...$attrs }"
    @update:model-value="emit('update:modelValue', $event)"
    @blur="emit('blur', $event)"
    @change="emit('change', $event)"
  >
    <template v-for="(_, name) in ($slots as Record<string, unknown>)" #[name]="slotProps" :key="name">
      <slot :name="name" v-bind="slotProps || {}" />
    </template>
  </UInput>
</template>
