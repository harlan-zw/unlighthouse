import type { VNodeChild } from 'vue'
import { useOverlay } from '#imports'
import UiConfirmDialog from '../components/element/UiConfirmDialog.vue'

/** `danger` for an action that destroys or revokes; `default` for any other. */
export type ConfirmTone = 'danger' | 'default'

/**
 * A typed confirmation: the confirm button stays disabled until the person
 * types `phrase`, such as the Team name. Spaces around the input never count.
 */
export interface ConfirmTypedPhrase {
  readonly phrase: string
  /** `exact` (default), or `ignore-case` for an email address. */
  readonly match?: 'exact' | 'ignore-case'
}

/**
 * What the dialog does when `action` fails. `Close` rejects the
 * `useConfirm()` promise with the error. `Stay` keeps the dialog open with
 * `message(error)` above the buttons, so the person can retry or cancel.
 */
export type ConfirmFailure
  = | { readonly _tag: 'Close' }
    | { readonly _tag: 'Stay', readonly message: (error: unknown) => string }

/** What the body render function and `#body` slot receive. */
export interface ConfirmBodyState {
  /** The last failed action's error under `Stay`, else null. */
  readonly error: unknown
}

/** Whether `input` matches the typed confirmation. Pure, for a test or a server check. */
export function confirmTypedMatches(typed: ConfirmTypedPhrase, input: string): boolean {
  const value = input.trim()
  const phrase = typed.phrase.trim()
  if (!phrase)
    return false
  return typed.match === 'ignore-case'
    ? value.toLowerCase() === phrase.toLowerCase()
    : value === phrase
}

export interface ConfirmOptions {
  /** A question that names the action and its object: "Disconnect Google?" */
  readonly title: string
  /** The consequence, in one or two short sentences. */
  readonly description?: string
  /** A verb for the action: "Disconnect", "Remove", "Delete". Never "OK". */
  readonly confirmLabel: string
  readonly cancelLabel?: string
  readonly tone?: ConfirmTone
  /** Rich content under the description: `() => h('p', [h('strong', site.name), ' stops syncing.'])`. */
  readonly body?: (state: ConfirmBodyState) => VNodeChild
  /** Asks the person to type a phrase before the confirm button works. */
  readonly typed?: ConfirmTypedPhrase
  /** Default `Close`. */
  readonly failure?: ConfirmFailure
  /**
   * The work to run on confirm. The dialog shows its loading state until the
   * action settles, then closes. A rejected action rejects the returned
   * promise with the same error.
   */
  readonly action?: () => Promise<unknown>
}

/** How the dialog closed. Nuxt UI's overlay hands it to `useConfirm()`. */
export type ConfirmResult
  = | { readonly _tag: 'Confirmed' }
    | { readonly _tag: 'Cancelled' }
    | { readonly _tag: 'ActionFailed', readonly error: unknown }

/** Escape and a click outside close the overlay with no result. */
function toAnswer(result: ConfirmResult | undefined): boolean {
  if (result?._tag === 'ActionFailed')
    throw result.error
  return result?._tag === 'Confirmed'
}

/**
 * Ask before an action that is hard to undo.
 *
 * ```ts
 * const confirm = useConfirm()
 * if (!await confirm({ title: 'Remove teammate?', confirmLabel: 'Remove', tone: 'danger' }))
 *   return
 * ```
 *
 * Resolves `true` only for the confirm button. Cancel, Escape, and a click
 * outside resolve `false`. Pass `action` to run the work inside the dialog:
 *
 * ```ts
 * await confirm({ title: 'Remove Site?', confirmLabel: 'Remove', action: () => removeSite(id) })
 * ```
 *
 * For a delete that cannot be undone, ask for a typed confirmation and keep
 * the dialog open on failure:
 *
 * ```ts
 * await confirm({
 *   title: `Delete ${team.name}?`,
 *   confirmLabel: 'Delete Team',
 *   typed: { phrase: team.name },
 *   failure: { _tag: 'Stay', message: () => 'Could not delete the Team. Try again.' },
 *   action: () => deleteTeam(team.id),
 * })
 * ```
 *
 * Call it in `setup`; the returned function may run any time later. Needs
 * `<UApp>`, which mounts Nuxt UI's overlay provider.
 */
export function useConfirm(): (options: ConfirmOptions) => Promise<boolean> {
  const overlay = useOverlay()
  // One overlay per question: `destroyOnClose` removes it after it leaves, so
  // a page that asks many times holds no dialog it is not showing.
  return options => overlay.create(UiConfirmDialog, { destroyOnClose: true })
    .open({ ...options })
    .then(result => toAnswer(result as ConfirmResult | undefined))
}
