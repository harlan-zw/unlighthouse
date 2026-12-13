<script setup lang="ts">
import type { UiNavLink } from '#layers/design-system/app/shared/nav'
import { useLocalStorage } from '@vueuse/core'

const { groupId, label, links } = defineProps<{
  groupId: string
  label: string
  links: UiNavLink[]
}>()

const emit = defineEmits<{ navigate: [] }>()

const route = useRoute()
const collapsed = useLocalStorage<Record<string, boolean>>('unlighthouse:nav-sections-collapsed', {})

const hasActiveLink = computed(() => links.some(link =>
  link.active
    ? link.active(route.path)
    : route.path === link.to || route.path.startsWith(`${link.to}/`),
))

const open = computed(() => hasActiveLink.value || !collapsed.value[groupId])

function toggle() {
  collapsed.value = { ...collapsed.value, [groupId]: open.value }
}
</script>

<template>
  <div>
    <button
      type="button"
      class="flex min-h-11 items-center gap-1 w-full px-1 mb-1 rounded text-sm font-medium text-dimmed hover:text-default transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accented dark:text-muted lg:min-h-0 lg:text-xs"
      :aria-expanded="open"
      @click="toggle"
    >
      <UiIcon
        name="chevron-right"
        class="size-3 shrink-0 transition-transform duration-150"
        :class="open ? 'rotate-90' : ''"
        aria-hidden="true"
      />
      {{ label }}
    </button>
    <UiNavList
      v-show="open"
      variant="sidebar"
      tone="default"
      class="pl-0"
      :links="links"
      :label="label"
      active-mode="prefix"
      @click="emit('navigate')"
    />
  </div>
</template>
