// Wrong commands that must not compile. Nothing imports this file. When a guard
// in `defineCommand` stops working, its `@ts-expect-error` line becomes the
// error, and the `typecheck` job fails.

import { z } from 'zod'
import { defineCommand } from './define'

const base = {
  name: 'canary',
  description: 'A canary.',
  output: z.object({}),
}
const noFields = z.object({})
const namesTarget = z.object({
  id: z.string(),
})
const optionalConfirm = z.object({
  confirm: z.string().optional(),
})
const requiredConfirm = z.object({
  confirm: z.string(),
})

export const allowed = [
  defineCommand({ ...base, effect: 'read', input: noFields }),
  defineCommand({ ...base, effect: 'destroy', input: optionalConfirm }),
  defineCommand({
    ...base,
    effect: 'destroy',
    input: namesTarget,
    mcp: { hidden: true },
  }),
]

export const rejected = [
  // @ts-expect-error A command states its effect.
  defineCommand({ ...base, input: noFields }),
  // @ts-expect-error A tool that deletes takes `confirm`.
  defineCommand({ ...base, effect: 'destroy', input: namesTarget }),
  // @ts-expect-error A required `confirm` leaves no way to ask for the preview.
  defineCommand({ ...base, effect: 'destroy', input: requiredConfirm }),
]
