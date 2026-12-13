<script setup lang="ts">
import { useSiteMenu } from '~/features/navigation/useSiteMenu'

const {
  slug,
  sites,
  name,
  selectItems,
  error,
  status,
  refresh,
  switching,
  switchSite,
} = useSiteMenu()
</script>

<template>
  <div class="flex min-w-0 items-center gap-1">
    <USelectMenu
      v-if="sites.length > 1 && !error"
      :model-value="slug"
      :items="selectItems"
      value-key="slug"
      :filter-fields="['label', 'description']"
      :search-input="{ placeholder: 'Search sites' }"
      :disabled="switching"
      :loading="switching"
      variant="ghost"
      color="neutral"
      aria-label="Switch site"
      :ui="{ base: 'min-h-11 max-w-[min(18rem,50vw)] text-sm font-semibold lg:min-h-9', content: 'w-72 max-w-[calc(100vw-2rem)]', item: 'min-h-11 lg:min-h-9' }"
      @update:model-value="switchSite"
    >
      <template #leading>
        <UiFavicon :domain="slug" :size="18" alt="" />
      </template>
      <span class="truncate">{{ name }}</span>
      <template #item-leading="{ item }">
        <UiFavicon v-if="item.url" :domain="item.slug" :size="18" alt="" />
      </template>
      <template #empty>
        No matching sites
      </template>
    </USelectMenu>
    <NuxtLink
      v-else
      :to="`/sites/${encodeURIComponent(slug)}`"
      class="flex min-h-11 min-w-0 items-center gap-2 px-1 text-sm font-semibold lg:min-h-9"
    >
      <UiFavicon :domain="slug" :size="18" alt="" />
      <span class="truncate">{{ name }}</span>
    </NuxtLink>
    <UiButton v-if="error" purpose="quiet" icon="refresh" aria-label="Retry sites" class="min-h-11 min-w-11 lg:min-h-9 lg:min-w-9" @click="() => refresh()" />
    <UiIcon v-else-if="status === 'pending'" name="loading" class="size-4 motion-safe:animate-spin text-muted" aria-label="Loading sites" />
  </div>
</template>
