<script setup lang="ts">
import { useSiteMenu } from '~/features/navigation/useSiteMenu'

const emit = defineEmits<{ navigate: [] }>()

const route = useRoute()
const {
  slug,
  sites,
  name,
  otherCount,
  buildDropdownItems,
} = useSiteMenu()

const open = ref(false)
const sitePath = computed(() => `/sites/${encodeURIComponent(slug.value)}`)
const headerActive = computed(() => route.path.replace(/\/$/, '') === sitePath.value)
const showBack = computed(() => sites.value.length > 1)
const showMenu = computed(() => Boolean(slug.value) && (otherCount.value > 0 || !useIsStatic()))
const dropdownItems = computed(() => open.value
  ? buildDropdownItems(() => emit('navigate'))
  : [])

function isActiveItem(item: unknown): boolean {
  return Boolean(item && typeof item === 'object' && 'active' in item && (item as { active?: boolean }).active)
}

function itemSiteSlug(item: unknown): string | null {
  return item && typeof item === 'object' && 'siteSlug' in item
    ? String((item as { siteSlug?: string }).siteSlug || '')
    : null
}
</script>

<template>
  <!-- Mirrors nuxtseo.com ProSingleSiteSidebarNav: back cap + site overview link + switch menu -->
  <div class="mb-1 flex items-center rounded-md border border-default bg-default">
    <UiTooltip v-if="showBack" text="All sites" side="bottom" trigger-as="child">
      <NuxtLink
        to="/?all=1"
        aria-label="All sites"
        class="flex size-11 shrink-0 items-center justify-center rounded-l-[5px] border-r border-default text-dimmed transition-colors hover:bg-elevated hover:text-default focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--ui-border-accented) lg:h-7 lg:w-6"
        @click="emit('navigate')"
      >
        <UiIcon name="back" class="size-4" aria-hidden="true" />
      </NuxtLink>
    </UiTooltip>

    <NuxtLink
      :to="sitePath"
      class="flex min-h-11 min-w-0 flex-1 items-center gap-2 px-2 py-1 text-sm font-medium transition-colors hover:bg-elevated focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accented lg:h-7 lg:min-h-0"
      :class="[
        !showBack ? 'rounded-l-[5px]' : undefined,
        !showMenu ? 'rounded-r-[5px]' : undefined,
        headerActive
          ? 'text-highlighted'
          : 'text-muted hover:text-default',
      ]"
      :aria-current="headerActive ? 'page' : undefined"
      title="Site overview & scan history"
      @click="emit('navigate')"
    >
      <span class="inline-flex size-5 shrink-0 items-center justify-center rounded-md border border-default bg-default">
        <UiFavicon :domain="slug" :size="12" alt="" />
      </span>
      <span class="truncate">{{ name }}</span>
    </NuxtLink>

    <UDropdownMenu
      v-if="showMenu"
      v-model:open="open"
      :items="dropdownItems"
      :content="{ align: 'end', sideOffset: 6 }"
      :ui="{ content: 'w-60 max-h-80' }"
      :modal="false"
    >
      <button
        type="button"
        class="flex size-11 shrink-0 items-center justify-center rounded-r-[5px] text-dimmed transition-colors hover:bg-elevated hover:text-default cursor-pointer focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--ui-border-accented) lg:h-7 lg:w-6"
        :aria-label="`Switch site from ${name}`"
      >
        <UiIcon name="expand" class="size-4" aria-hidden="true" />
      </button>

      <template #item-leading="{ item }">
        <UiFavicon v-if="itemSiteSlug(item)" :domain="itemSiteSlug(item)!" :size="16" alt="" class="shrink-0" />
      </template>

      <template #item-trailing="{ item }">
        <UiIcon v-if="isActiveItem(item)" name="check" class="size-4 text-highlighted shrink-0" aria-hidden="true" />
      </template>
    </UDropdownMenu>
  </div>
</template>
