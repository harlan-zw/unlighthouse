<script setup lang="ts">
import type { BestPracticesReport } from '@unlighthouse/contracts/packs'
import type { UiStatProps } from '#layers/design-system/app/shared/stat'
import { BestPracticesReportSchema } from '@unlighthouse/contracts/packs'
import ReportCoverage from '~/features/scan/components/ReportCoverage.vue'

const props = defineProps<{ report: unknown, scanBase: string }>()

const report = computed(() => BestPracticesReportSchema.parse(props.report))

const stats = computed<UiStatProps[]>(() => [
  {
    title: 'Critical',
    value: report.value.severityCounts.critical,
    valueClass: report.value.severityCounts.critical > 0
      ? 'text-error'
      : undefined,
    animatedValue: false,
  },
  {
    title: 'Serious',
    value: report.value.severityCounts.serious,
    valueClass: report.value.severityCounts.serious > 0
      ? 'text-error'
      : undefined,
    animatedValue: false,
  },
  {
    title: 'Moderate',
    value: report.value.severityCounts.moderate,
    valueClass: report.value.severityCounts.moderate > 0
      ? 'text-warning'
      : undefined,
    animatedValue: false,
  },
  {
    title: 'Minor',
    value: report.value.severityCounts.minor,
    animatedValue: false,
  },
])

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
  <div class="space-y-4">
    <UiStats variant="card" class="bg-(--ui-card-bg)" :data="stats" />

    <FindingsAccordion :findings="report.findings">
      <template #finding-body="{ finding }">
        <p v-if="finding.description" class="text-muted text-xs">
          {{ finding.description }}
        </p>
        <p v-if="finding.fixHint" class="text-xs text-default">
          {{ finding.fixHint }}
        </p>
        <ul v-if="sampleElementsOf(finding).length" class="space-y-1.5">
          <li v-for="(el, i) in sampleElementsOf(finding)" :key="i" class="space-y-1">
            <CodeBlock inline :code="el.selector || el.snippet || ''" class="inline-block rounded-md px-2 py-0.5 text-xs text-highlighted" />
            <div v-if="el.nodeLabel" class="text-xs text-muted">
              {{ el.nodeLabel }}
            </div>
          </li>
        </ul>
      </template>
    </FindingsAccordion>

    <ReportCoverage :coverage="report.coverage" :findings="report.findings.length" />
  </div>
</template>
