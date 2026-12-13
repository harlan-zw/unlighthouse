<script setup lang="ts">
import type { A11yReport } from '@unlighthouse/contracts/packs'
import type { UiStatProps } from '#layers/design-system/app/shared/stat'
import { A11yReportSchema } from '@unlighthouse/contracts/packs'
import ReportCoverage from '~/features/scan/components/ReportCoverage.vue'

const props = defineProps<{ report: unknown, scanBase?: string }>()

const report = computed(() => A11yReportSchema.parse(props.report))

const stats = computed<UiStatProps[]>(() => [
  {
    title: 'Reported element violations',
    value: report.value.totalViolations,
    valueClass: report.value.totalViolations > 0
      ? 'text-error'
      : undefined,
    animatedValue: false,
  },
  {
    title: 'Critical rules',
    value: report.value.severityCounts.critical,
    valueClass: report.value.severityCounts.critical > 0
      ? 'text-error'
      : undefined,
    animatedValue: false,
  },
  {
    title: 'Unique rules',
    value: report.value.findings.length,
    animatedValue: false,
  },
  {
    title: 'Routes analysed',
    value: report.value.routesAnalysed,
    animatedValue: false,
  },
])

type TopElement = A11yReport['findings'][number]['topElements'][number]
function isTopElement(value: unknown): value is TopElement {
  if (!value || typeof value !== 'object')
    return false
  return 'selector' in value
    && typeof value.selector === 'string'
    && 'snippet' in value
    && (value.snippet === null || typeof value.snippet === 'string')
    && 'nodeLabel' in value
    && (value.nodeLabel === null || typeof value.nodeLabel === 'string')
    && 'firstSeenOn' in value
    && typeof value.firstSeenOn === 'string'
}

function topElementsOf(finding: Record<string, unknown>): TopElement[] {
  return Array.isArray(finding.topElements)
    ? finding.topElements.filter(isTopElement)
    : []
}

const limitsTooltip = computed(() => {
  const parts = ['Automated checks do not cover every accessibility requirement.']
  if (report.value.findings.some(f => f.elementCount === 0))
    parts.push('Some failed checks have no element details.')
  return parts.join(' ')
})
</script>

<template>
  <div class="space-y-4">
    <UiStats variant="card" :data="stats" />

    <div class="flex justify-end">
      <UiHelpLabel text="Check limits" :tooltip="limitsTooltip" />
    </div>

    <FindingsAccordion :findings="report.findings">
      <template #finding-body="{ finding }">
        <p v-if="finding.description" class="text-muted text-xs">
          {{ finding.description }}
        </p>
        <p v-if="finding.fixHint" class="text-xs bg-elevated p-2 rounded">
          {{ finding.fixHint }}
        </p>
        <div v-if="topElementsOf(finding).length" class="space-y-2">
          <div v-for="(el, i) in topElementsOf(finding)" :key="i" class="rounded border border-default p-2">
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
