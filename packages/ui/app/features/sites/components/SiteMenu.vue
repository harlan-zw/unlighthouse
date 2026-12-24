<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui'
import type { SiteHomeRow } from '~/features/sites/home'

const { row } = defineProps<{ row: SiteHomeRow }>()
const emit = defineEmits<{ edit: [], remove: [], register: [] }>()

const { openRunScan } = useRunScanModal()

const items = computed<DropdownMenuItem[][]>(() => [
  [
    {
      label: 'Run scan',
      icon: 'play',
      onSelect: () => openRunScan(row.url),
    },
    { label: 'Scan history', icon: 'history', to: `/sites/${encodeURIComponent(row.slug)}` },
  ],
  row.registered
    ? [
        {
          label: 'Edit site',
          icon: 'edit',
          onSelect: () => emit('edit'),
        },
        {
          label: 'Remove site',
          icon: 'delete',
          color: 'error',
          onSelect: () => emit('remove'),
        },
      ]
    : [
        {
          label: 'Register site',
          icon: 'add',
          onSelect: () => emit('register'),
        },
      ],
])
</script>

<template>
  <!-- Quiet until the card is hovered or focused. Touch has no hover, so it stays visible there. -->
  <div class="site-menu relative z-10 shrink-0 rounded-full bg-(--ui-card-bg)">
    <UDropdownMenu :items="items" :content="{ align: 'end', sideOffset: 4 }" :modal="false">
      <UiButton
        purpose="quiet"
        size="xs"
        icon="more-horizontal"
        :aria-label="`Actions for ${row.name}`"
        class="min-h-11 min-w-11 justify-center lg:min-h-8 lg:min-w-8"
      />
    </UDropdownMenu>
  </div>
</template>

<style>
@media (hover: hover) {
  .site-menu {
    position: absolute;
    top: 0.5rem;
    right: 0.5rem;
    opacity: 0;
    transition: opacity 150ms var(--ease-standard);
  }

  .site-menu:focus-within,
  .site-menu:has([data-state='open']),
  [data-site-card]:is(:hover, :focus-within) .site-menu {
    opacity: 1;
  }
}

@media (prefers-reduced-motion: reduce) {
  .site-menu {
    transition: none;
  }
}
</style>
