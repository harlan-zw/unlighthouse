<script setup lang="ts" generic="R">
import type { ExportColumn } from '../../utils/export-download'
import { downloadCsvText, downloadJson, tableToCsv, tableToRecords } from '../../utils/export-download'

/**
 * UiTableExport: the Export CSV and Export JSON actions for a data list.
 * VISION principle 7: every data list ships a way out.
 *
 * `UiTable` renders this when it gets `export-filename`. A table that pages on
 * the server holds one page only, so it mounts this directly with every row
 * the current filters match.
 */
const { filename, rows, columns } = defineProps<{
  /** File name without the extension, e.g. `queries-2026-11-11`. */
  filename: string
  /** Every row to export, in display order. Not one page. */
  rows: () => readonly R[]
  columns: readonly ExportColumn<R>[]
}>()

function exportCsv(): void {
  downloadCsvText(`${filename}.csv`, tableToCsv(rows(), columns))
}

function exportJson(): void {
  downloadJson(`${filename}.json`, tableToRecords(rows(), columns))
}
</script>

<template>
  <div data-ui="UiTableExport" class="flex items-center justify-end gap-1">
    <UiButton purpose="quiet" size="xs" icon="download" @click="exportCsv">
      Export CSV
    </UiButton>
    <UiButton purpose="quiet" size="xs" icon="download" @click="exportJson">
      Export JSON
    </UiButton>
  </div>
</template>
