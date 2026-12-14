import { describe, expect, it, vi } from 'vitest'
import { migrate, retryD1IdempotentWrite } from '../src/storage/d1-r2'

describe('d1 idempotent write retry', () => {
  it('backs off and retries documented transient failures', async () => {
    const operation = vi.fn()
      .mockRejectedValueOnce(new Error('D1_ERROR: Network connection lost'))
      .mockRejectedValueOnce(new Error('D1_ERROR: storage caused object to be reset'))
      .mockResolvedValue('written')
    const delays: number[] = []

    await expect(retryD1IdempotentWrite(operation, {
      sleep: async (milliseconds) => { delays.push(milliseconds) },
      random: () => 0.5,
    })).resolves.toBe('written')

    expect(operation).toHaveBeenCalledTimes(3)
    expect(delays).toEqual([100, 200])
  })

  it('unwraps nested error.cause chains for Drizzle-wrapped D1 transient errors', async () => {
    const locked = new Error('Failed query', {
      cause: new Error('D1_ERROR: database is locked'),
    })
    const nestedReset = new Error('Failed query', {
      cause: new Error('D1 wrapper', {
        cause: new Error('D1_ERROR: Network connection lost'),
      }),
    })
    const operation = vi.fn()
      .mockRejectedValueOnce(locked)
      .mockRejectedValueOnce(nestedReset)
      .mockResolvedValue('written')

    await expect(retryD1IdempotentWrite(operation, {
      sleep: async () => {},
      random: () => 0.5,
    })).resolves.toBe('written')

    expect(operation).toHaveBeenCalledTimes(3)
  })

  it('handles circular error.cause chains without infinite recursion', async () => {
    const transientOuter = new Error('Failed query')
    const transientInner = new Error('D1_ERROR: database is locked', { cause: transientOuter })
    ;(transientOuter as Error & { cause?: unknown }).cause = transientInner

    const retryOp = vi.fn()
      .mockRejectedValueOnce(transientOuter)
      .mockResolvedValue('recovered')

    await expect(retryD1IdempotentWrite(retryOp, {
      sleep: async () => {},
    })).resolves.toBe('recovered')
    expect(retryOp).toHaveBeenCalledTimes(2)

    const nonTransientOuter = new Error('Failed query')
    const nonTransientInner = new Error('D1_ERROR: UNIQUE constraint failed', { cause: nonTransientOuter })
    ;(nonTransientOuter as Error & { cause?: unknown }).cause = nonTransientInner

    const failOp = vi.fn().mockRejectedValue(nonTransientOuter)

    await expect(retryD1IdempotentWrite(failOp, {
      sleep: async () => {},
    })).rejects.toBe(nonTransientOuter)
    expect(failOp).toHaveBeenCalledOnce()
  })

  it('does not repeat unknown failures', async () => {
    const error = new Error('D1_ERROR: UNIQUE constraint failed')
    const operation = vi.fn().mockRejectedValue(error)

    await expect(retryD1IdempotentWrite(operation, {
      sleep: async () => {},
    })).rejects.toBe(error)
    expect(operation).toHaveBeenCalledOnce()
  })
})

describe('d1 migrate idempotency', () => {
  it('ignores Drizzle-wrapped duplicate column and already exists migration errors', async () => {
    const db = {
      prepare: vi.fn(() => ({
        run: vi.fn().mockRejectedValue(new Error('Failed query', {
          cause: new Error('D1_ERROR: duplicate column name: score'),
        })),
      })),
    } as unknown as D1Database

    await expect(migrate(db)).resolves.toBeUndefined()
    expect(db.prepare).toHaveBeenCalled()
  })

  it('rethrows non-idempotent circular cause errors without infinite recursion', async () => {
    const outer = new Error('Failed query')
    const inner = new Error('D1_ERROR: syntax error', { cause: outer })
    ;(outer as Error & { cause?: unknown }).cause = inner
    const db = {
      prepare: vi.fn(() => ({
        run: vi.fn().mockRejectedValue(outer),
      })),
    } as unknown as D1Database

    await expect(migrate(db)).rejects.toBe(outer)
  })
})
