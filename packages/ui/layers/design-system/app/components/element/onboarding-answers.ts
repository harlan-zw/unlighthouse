// The onboarding "About you" questions: display data only (id/label), ordered.
// The ids are shared with gscdump.com and Request Indexing, which keep a copy of
// this file. Change an id in all three repositories or not at all.
// The goal list is per product and lives in onboarding-intents.ts.
import { ONBOARDING_INTENTS } from './onboarding-intents'

export const ONBOARDING_ROLES = [
  { id: 'solo', label: 'Solo developer' },
  { id: 'business-owner', label: 'Site or business owner' },
  { id: 'agency', label: 'Agency or freelancer' },
  { id: 'in-house', label: 'In-house team' },
  { id: 'tool-builder', label: 'Building an SEO tool' },
  { id: 'other', label: 'Something else' },
] as const

export const ONBOARDING_SITE_COUNTS = [
  { id: '1', label: '1' },
  { id: '2-5', label: '2–5' },
  { id: '6-20', label: '6–20' },
  { id: '21+', label: '21+' },
] as const

export const ONBOARDING_SEO_EXPERIENCE = [
  { id: 'new', label: 'New to it' },
  { id: 'basics', label: 'Know the basics' },
  { id: 'professional', label: 'Do it for a living' },
] as const

export type OnboardingRole = (typeof ONBOARDING_ROLES)[number]['id']
export type OnboardingSiteCount = (typeof ONBOARDING_SITE_COUNTS)[number]['id']
export type OnboardingSeoExperience = (typeof ONBOARDING_SEO_EXPERIENCE)[number]['id']

export const ONBOARDING_ROLE_IDS = ONBOARDING_ROLES.map(option => option.id) as [OnboardingRole, ...OnboardingRole[]]
export const ONBOARDING_SITE_COUNT_IDS = ONBOARDING_SITE_COUNTS.map(option => option.id) as [OnboardingSiteCount, ...OnboardingSiteCount[]]
export const ONBOARDING_SEO_EXPERIENCE_IDS = ONBOARDING_SEO_EXPERIENCE.map(option => option.id) as [OnboardingSeoExperience, ...OnboardingSeoExperience[]]
export const ONBOARDING_INTENT_IDS = ONBOARDING_INTENTS.map(intent => intent.id) as [string, ...string[]]

/** Free text under the goals question. The server schema enforces the same limit. */
export const ONBOARDING_OTHER_MAX_LENGTH = 500

export const ONBOARDING_QUESTIONS = {
  role: 'What best describes you?',
  siteCount: 'How many websites do you look after?',
  seoExperience: 'How comfortable are you with SEO?',
  intents: 'What do you want to do with Nuxt SEO Pro?',
} as const

/**
 * Every string `UiOnboardingAnswers` renders besides the option labels. COPY.md
 * (Onboarding About you) owns the defaults. A site that extends the layer
 * passes its own through the component's `copy` prop, one key or all of them.
 */
export interface OnboardingAnswersCopy {
  roleQuestion: string
  siteCountQuestion: string
  seoExperienceQuestion: string
  intentsQuestion: string
  intentsHint: string
  otherLabel: string
  otherPlaceholder: string
}

export const ONBOARDING_ANSWERS_COPY: Readonly<OnboardingAnswersCopy> = {
  roleQuestion: ONBOARDING_QUESTIONS.role,
  siteCountQuestion: ONBOARDING_QUESTIONS.siteCount,
  seoExperienceQuestion: ONBOARDING_QUESTIONS.seoExperience,
  intentsQuestion: ONBOARDING_QUESTIONS.intents,
  intentsHint: 'Pick any that fit.',
  otherLabel: 'Anything else? Optional.',
  otherPlaceholder: 'Tell us what you\'re after',
}

/** Label lookup for stored ids. An unknown id renders as itself. */
export function onboardingAnswerLabel(options: readonly { id: string, label: string }[], id: string): string {
  return options.find(option => option.id === id)?.label ?? id
}

/** The help step's unsaved answers. A single-choice question with no chip picked is `undefined`. */
export interface OnboardingAnswersDraft {
  role?: OnboardingRole
  siteCount?: OnboardingSiteCount
  seoExperience?: OnboardingSeoExperience
  intents: string[]
  other: string
}

export function emptyOnboardingAnswersDraft(): OnboardingAnswersDraft {
  return { intents: [], other: '' }
}

/** True when the user picked a chip or wrote text, so there is something to save. */
export function hasOnboardingAnswers(draft: OnboardingAnswersDraft): boolean {
  return !!(draft.role || draft.siteCount || draft.seoExperience || draft.intents.length || draft.other.trim())
}
