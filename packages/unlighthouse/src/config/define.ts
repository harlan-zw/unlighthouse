import type { UserConfig } from '@unlighthouse/contracts'
import type { InputConfig } from 'c12'

export type { UserConfig }

/** Checks an `unlighthouse.config.ts` file against the supported options. */
export function defineUnlighthouseConfig(config: InputConfig<UserConfig>): InputConfig<UserConfig> {
  return config
}
