<script setup lang="ts">
import type { ReportCoverage } from '~/features/scan/pack-presentation'
import { categoryCoverageSummary } from '~/features/scan/pack-presentation'

const props = defineProps<{ coverage: ReportCoverage, findings: number }>()
const summary = computed(() => categoryCoverageSummary(props.coverage, props.findings))
</script>

<template>
  <div class="space-y-2 text-xs text-muted">
    <UiEmptyState v-if="summary.title" icon="search" :title="summary.title" compact />
    <p v-if="coverage.missing > 0">
      {{ summary.scope }}<template v-if="summary.missing">
        · {{ summary.missing }}
      </template>
    </p>
  </div>
</template>
