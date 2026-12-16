import type { NuxtModule } from '@nuxt/schema'
import type { UnlighthouseDevframeOptions } from './index'
import { addVitePlugin, defineNuxtModule } from '@nuxt/kit'

export interface ModuleOptions extends Omit<UnlighthouseDevframeOptions, 'auditor'> {
  /** Set false to skip the Unlighthouse dock. */
  enabled?: boolean
}

declare module '@nuxt/schema' {
  interface NuxtConfig {
    unlighthouse?: Partial<ModuleOptions>
  }
  interface NuxtOptions {
    unlighthouse: ModuleOptions
  }
}

/** Mount the Unlighthouse dock in Nuxt DevTools during development. */
const module: NuxtModule<ModuleOptions> = defineNuxtModule<ModuleOptions>({
  meta: {
    name: '@unlighthouse/devframe/nuxt',
    configKey: 'unlighthouse',
    compatibility: { nuxt: '^4.5.0' },
  },
  defaults: { enabled: true },
  setup({ enabled, ...options }, nuxt) {
    const devtools = nuxt.options.devtools
    if (!enabled || !nuxt.options.dev || devtools === false || (typeof devtools === 'object' && devtools.enabled === false))
      return

    // Nuxt runs Vite in middleware mode, so Vite never learns the address.
    // The listen hook gives the dev server's URL.
    const urls: string[] = []
    nuxt.hook('listen', (_server, listener: { url?: string }) => {
      if (listener.url)
        urls.push(listener.url)
    })

    addVitePlugin(async () => {
      // Keep the optional DevTools peer out of skipped module paths.
      const { createUnlighthouseVitePlugin } = await import('./vite')
      return createUnlighthouseVitePlugin(options, () => urls)
    })
  },
})

export default module
