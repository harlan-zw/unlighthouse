/**
 * What an async data region shows: one of four states, decided in one place.
 *
 * A region used to take `loading` and `items` and render its empty copy for
 * anything else. A failed read left `items` empty, so the Search Console
 * Overview told a user "No queries in this window" while the server returned a
 * 503. A read that had not started yet did the same. The empty copy is a claim
 * about the user's data, and only a successful answer can make it.
 *
 * So a region takes this union instead. `empty` exists only when a read
 * succeeded and held nothing, and a template switches on `_tag`, so no branch
 * can show the empty copy for a failure or for a read still in flight.
 *
 * A refetch keeps the frame. A read in flight over an answer already shown is
 * `data` with `refreshing`, never `loading`, so rows never flash to skeletons
 * when a filter or period changes.
 */
export type ViewState<T>
  = | { readonly _tag: 'loading' }
    | { readonly _tag: 'error', readonly error: unknown }
    | { readonly _tag: 'empty' }
    | {
      readonly _tag: 'data'
      readonly data: T
      /**
       * A later read is in flight while this answer is on screen. The region
       * keeps the answer, dims it and marks itself busy until the read lands.
       */
      readonly refreshing: boolean
      /**
       * A later read failed while an earlier answer is still on screen. The
       * region keeps the rows and says the refresh failed, so a failed refresh
       * never throws away evidence and never passes for fresh data.
       */
      readonly refreshError: unknown
    }

export type ViewStateTag = ViewState<unknown>['_tag']

/**
 * A region whose read starts on a user action, such as a free tool's submit.
 * Before the first action no read exists, so the region is `idle`: never
 * `loading`, which would spin forever, and never `empty`, which would claim an
 * answer nobody asked for.
 */
export type RunState<T> = { readonly _tag: 'idle' } | ViewState<T>

export interface ViewStateInput<T> {
  /** A read is in flight. */
  readonly pending: boolean
  /** The last read's failure. Any falsy value means it did not fail. */
  readonly error: unknown
  /**
   * The last successful answer. `null` or `undefined` means no read has
   * succeeded yet, which covers a read that has not started: on the server, or
   * before its inputs resolve.
   */
  readonly data: T | null | undefined
  /** Whether a successful answer holds nothing to show. */
  readonly isEmpty: (data: T) => boolean
}

const LOADING: ViewState<never> = { _tag: 'loading' }
const EMPTY: ViewState<never> = { _tag: 'empty' }

/**
 * Decide the state of a region. Pure.
 *
 * The order is the contract:
 * 1. An answer with something in it is `data`. A read in flight marks it
 *    `refreshing`, and a failed later read rides along as `refreshError`.
 * 2. Any other read in flight is `loading`. An empty answer is a claim about
 *    the old inputs, so it does not stand while a new read runs.
 * 3. A failure with nothing to show is `error`, never `empty`.
 * 4. No answer yet is `loading`, never `empty`.
 * 5. A successful answer with nothing in it is `empty`.
 */
export function viewState<T>(input: ViewStateInput<T>): ViewState<T> {
  const failed = Boolean(input.error)
  const answer = input.data
  const answered = answer !== null && answer !== undefined
  if (answered && !input.isEmpty(answer)) {
    return {
      _tag: 'data',
      data: answer,
      refreshing: input.pending,
      refreshError: failed ? input.error : null,
    }
  }
  if (input.pending)
    return LOADING
  if (failed)
    return { _tag: 'error', error: input.error }
  return answered ? EMPTY : LOADING
}

/** `viewState` for a list: an answer with no rows is `empty`. */
export function listViewState<L extends readonly unknown[]>(input: Omit<ViewStateInput<L>, 'isEmpty'>): ViewState<L> {
  return viewState<L>({
    ...input,
    isEmpty: rows => rows.length === 0,
  })
}

/**
 * Reshape the answer of a `data` state and keep every other state. A list that
 * maps its rows for display, such as table rows built from query rows, keeps
 * the state its read decided.
 */
export function mapViewState<A, B>(state: ViewState<A>, map: (data: A) => B): ViewState<B> {
  return state._tag === 'data'
    ? {
        _tag: 'data',
        data: map(state.data),
        refreshing: state.refreshing,
        refreshError: state.refreshError,
      }
    : state
}
