import type { Component } from 'vue'
import type { SemanticStatus } from '../composables/semanticColors'

// `UiToast` and `UiToaster` props. They live in this module, not the SFCs, so
// a consumer can name them in its own `defineProps`: the Vue SFC compiler
// resolves a type from a package `.ts` file and not from a package `.vue` file.

export interface ToastAction {
  label: string
  icon?: string
  to?: string
  onClick?: (e: MouseEvent) => void
  /** Visual emphasis. `primary` = filled, `neutral` = quiet. */
  color?: 'primary' | 'neutral'
}

export interface UiToastProps {
  /** Heading text (string or a render component). */
  title?: string | Component
  /** Body text (string or a render component). */
  description?: string | Component
  /** Semantic status — drives accent + default icon. Wins over `color`. */
  status?: SemanticStatus
  /** Nuxt UI color compatibility for existing `toast.add({ color })` call sites. */
  color?: 'primary' | 'secondary' | 'success' | 'info' | 'warning' | 'error' | 'neutral'
  /** Icon override. Defaults to the status icon. */
  icon?: string
  /** Inline action buttons. */
  actions?: ToastAction[]
  /**
   * Bug-report handler. When set, failure toasts (error/warning) that carry no
   * action of their own get a "Report bug" button. Wired by the app (the
   * design system must not reach for the feedback drawer itself).
   */
  reportBug?: (toast: { title?: string, description?: string }) => void
  /** Show the close button. */
  close?: boolean
  /** Auto-dismiss progress 0..1 (remaining), or false to hide the bar. */
  progress?: number | false
  /** Collapsed back card — fade content so the deck reads as peeking cards. */
  peek?: boolean
}

export interface UiToasterProps {
  position?: 'top-left' | 'top-center' | 'top-right' | 'bottom-left' | 'bottom-center' | 'bottom-right'
  /** Max cards rendered in the deck (older ones collapse into a "+N" pill). */
  max?: number
  /** Default auto-dismiss in ms; a per-toast `duration` overrides. 0 = sticky. */
  duration?: number
  /** Passed to every card: adds "Report bug" to failure toasts. See UiToast. */
  reportBug?: UiToastProps['reportBug']
}
