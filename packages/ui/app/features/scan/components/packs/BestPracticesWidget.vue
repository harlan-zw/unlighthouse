<script setup lang="ts">
import type { BestPracticesReport } from '@unlighthouse/contracts/packs'
import { BestPracticesReportSchema } from '@unlighthouse/contracts/packs'
import ReportCoverage from '~/features/scan/components/ReportCoverage.vue'

const props = defineProps<{ report: unknown, scanBase: string }>()

const report = computed(() => BestPracticesReportSchema.parse(props.report))

type SampleElement = BestPracticesReport['findings'][number]['sampleElements'][number]
function isSampleElement(value: unknown): value is SampleElement {
  if (!value || typeof value !== 'object')
    return false
  return 'selector' in value
    && (value.selector === null || typeof value.selector === 'string')
    && 'snippet' in value
    && (value.snippet === null || typeof value.snippet === 'string')
    && 'nodeLabel' in value
    && (value.nodeLabel === null || typeof value.nodeLabel === 'string')
}

function sampleElementsOf(finding: Record<string, unknown>): SampleElement[] {
  return Array.isArray(finding.sampleElements)
    ? finding.sampleElements.filter(isSampleElement)
    : []
}
</script>

<template>
  <div class="space-y-6">
    <div class="grid grid-cols-2 lg:grid-cols-4 gap-4">
      <UiStat card title="Critical" :value="report.severityCounts.critical" :value-class="report.severityCounts.critical > 0 ? 'text-error' : undefined" :animated-value="false" />
      <UiStat card title="Serious" :value="report.severityCounts.serious" :value-class="report.severityCounts.serious > 0 ? 'text-error' : undefined" :animated-value="false" />
      <UiStat card title="Moderate" :value="report.severityCounts.moderate" :value-class="report.severityCounts.moderate > 0 ? 'text-warning' : undefined" :animated-value="false" />
      <UiStat card title="Minor" :value="report.severityCounts.minor" :animated-value="false" />
    </div>

    <FindingsAccordion :findings="report.findings" title="Best Practices Issues">
      <template #finding-body="{ finding }">
        <p v-if="finding.description" class="text-muted text-xs">
          {{ finding.description }}
        </p>
        <p v-if="finding.fixHint" class="text-xs bg-elevated p-2 rounded">
          {{ finding.fixHint }}
        </p>
        <div v-if="sampleElementsOf(finding).length" class="space-y-2">
          <div v-for="(el, i) in sampleElementsOf(finding)" :key="i" class="rounded border border-default p-2">
            <CodeBlock inline :code="el.selector || el.snippet || ''" />
            <div v-if="el.nodeLabel" class="text-xs text-muted mt-1">
              {{ el.nodeLabel }}
            </div>
          </div>
        </div>
      </template>
    </FindingsAccordion>

    <ReportCoverage :coverage="report.coverage" :findings="report.findings.length" />
  </div>
</template>
