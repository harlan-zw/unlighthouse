import { describe, expect, it } from 'vitest'
import { fieldColumns, MAX_FIELD_CELLS, scanField } from '../app/features/scan/scan-field'

describe('scan field', () => {
  it('draws one spark per audit', () => {
    expect(scanField({
      scanned: 2,
      failed: 1,
      running: 1,
      total: 6,
    })).toEqual({
      cells: [
        'done',
        'done',
        'failed',
        'running',
        'waiting',
        'waiting',
      ],
      perCell: 1,
    })
  })

  it('draws failures the engine counts apart from results', () => {
    const count = (cells: string[], state: string) => cells.filter(cell => cell === state).length
    const some = scanField({
      scanned: 6,
      failed: 4,
      running: 0,
      total: 10,
    }).cells
    expect([
      count(some, 'done'),
      count(some, 'failed'),
      count(some, 'waiting'),
    ]).toEqual([6, 4, 0])
    const all = scanField({
      scanned: 0,
      failed: 10,
      running: 0,
      total: 10,
    }).cells
    expect(count(all, 'failed')).toBe(10)
  })

  it('groups a large scan and still shows a single failure', () => {
    const { cells, perCell } = scanField({
      scanned: 1200,
      failed: 1,
      running: 4,
      total: 2408,
    })
    expect(perCell).toBe(11)
    expect(cells.length).toBeLessThanOrEqual(MAX_FIELD_CELLS)
    expect(cells.filter(cell => cell === 'failed')).toHaveLength(1)
  })

  it('balances rows within the width it has', () => {
    expect(fieldColumns(120, 58)).toBe(40)
    expect(fieldColumns(61, 60)).toBe(31)
    expect(fieldColumns(12, 58)).toBe(58)
    expect(fieldColumns(5, 0)).toBe(1)
  })

  it('stays within bounds before discovery and past the total', () => {
    expect(scanField({
      scanned: 0,
      failed: 0,
      running: 0,
      total: 0,
    }).cells).toEqual([])
    expect(scanField({
      scanned: 9,
      failed: 0,
      running: 3,
      total: 4,
    }).cells).toEqual(['done', 'done', 'done', 'done'])
  })
})
