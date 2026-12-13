<script setup lang="ts">
import NewScanForm from '~/features/scan/components/NewScanForm.vue'

// First-run scan setup. The `onboarding` middleware on `/` sends users here
// when there are no sites and no scans yet; it's also reachable directly.
definePageMeta({ layout: 'onboarding' })
usePageTitle('First Audit')

const { unlighthouseVersion } = useRuntimeConfig().public
</script>

<template>
  <div class="w-full space-y-6">
    <div class="flex flex-col items-center gap-2 text-center">
      <div class="flex flex-wrap items-center justify-center gap-3">
        <Brand variant="beacon" size="lg" tag="h1" />
        <UiChip purpose="count" size="sm" mono>
          v{{ unlighthouseVersion }}
        </UiChip>
      </div>
      <p class="text-sm text-muted">
        Sitewide Lighthouse audits across mobile and desktop.
      </p>
    </div>

    <NewScanForm hide-cancel emphasis focused />

    <div class="flex justify-center">
      <a
        href="https://github.com/harlan-zw/unlighthouse"
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Unlighthouse on GitHub"
        class="inline-flex min-h-11 items-center gap-2 rounded-md px-3 text-xs font-medium text-muted transition-colors hover:bg-elevated hover:text-highlighted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--ui-border-accented) motion-reduce:transition-none"
      >
        <UiIcon name="github" class="size-4" aria-hidden="true" />
        <span>GitHub</span>
      </a>
    </div>
  </div>
</template>
