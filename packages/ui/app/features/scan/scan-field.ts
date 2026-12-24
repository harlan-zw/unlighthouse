export type FieldCell = 'done' | 'failed' | 'running' | 'waiting'

/** More sparks than this read as noise, so each one stands for several audits. */
export const MAX_FIELD_CELLS = 240

export interface ScanFieldInput {
  /** Audits with a result. The engine counts failed ones apart. */
  scanned: number
  failed: number
  running: number
  total: number
}

/** Columns that fill every row as evenly as the width allows, so none ends in a stray few. */
export function fieldColumns(cells: number, maxColumns: number): number {
  const widest = Math.max(1, Math.floor(maxColumns))
  if (cells <= widest)
    return widest
  return Math.ceil(cells / Math.ceil(cells / widest))
}

/** One cell per audit in the order they finish: done, failed, running, waiting. */
export function scanField(input: ScanFieldInput): { cells: FieldCell[], perCell: number } {
  const total = Math.max(0, Math.floor(input.total))
  const perCell = Math.max(1, Math.ceil(total / MAX_FIELD_CELLS))
  const count = Math.ceil(total / perCell)
  // A failure is never rounded away.
  const failed = Math.min(count, Math.ceil(input.failed / perCell))
  const finished = Math.min(count, Math.max(failed, Math.floor((input.scanned + input.failed) / perCell)))
  const running = Math.min(count - finished, Math.ceil(input.running / perCell))
  const cells = Array.from({ length: count }, (_, index): FieldCell => {
    if (index < finished - failed)
      return 'done'
    if (index < finished)
      return 'failed'
    return index < finished + running
      ? 'running'
      : 'waiting'
  })
  return { cells, perCell }
}
