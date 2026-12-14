<script setup lang="ts">
import type { ReportCoverage } from '~/features/scan/pack-presentation'
import { categoryCoverageSummary } from '~/features/scan/pack-presentation'

const props = defineProps<{ coverage: ReportCoverage, findings: number }>()
const summary = computed(() => categoryCoverageSummary(props.coverage, props.findings))
</script>

<template>
  <div v-if="summary.title || coverage.missing > 0" class="space-y-1.5 text-xs text-muted">
    <UiSummaryStrip
      v-if="summary.title"
      :status="coverage.analysed > 0 && coverage.missing > 0 ? 'warning' : 'neutral'"
      :title="summary.title"
    >
      <template v-if="coverage.missing > 0" #meta>
        <span class="text-xs text-muted tabular-nums shrink-0">
          {{ summary.scope }}<template v-if="summary.missing"> · {{ summary.missing }}</template>
        </span>
      </template>
    </UiSummaryStrip>
    <UiSummaryStrip
      v-else-if="coverage.missing > 0"
      status="warning"
      :title="summary.missing ? `${summary.scope} · ${summary.missing}` : summary.scope"
    />
  </div>
</template>
