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
        <Brand size="lg" tag="h1" />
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
      <UiButton
        purpose="quiet"
        size="xs"
        icon="github"
        to="https://github.com/harlan-zw/unlighthouse"
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Unlighthouse on GitHub"
        class="min-h-11"
      >
        GitHub
      </UiButton>
    </div>
  </div>
</template>
