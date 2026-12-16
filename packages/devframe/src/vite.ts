import type { Plugin, ViteDevServer } from 'vite'
import type { UnlighthouseDevframeOptions } from './index'
import { createPluginFromDevframe } from '@vitejs/devtools-kit/node'
import { createUnlighthouseDevframe } from './index'

type Hook = ((...args: any[]) => unknown) | { handler: (...args: any[]) => unknown } | undefined

/** Runs the devtools kit's own hook first, when it has one. */
function chain(original: Hook, extra: (this: any, ...args: any[]) => void): (this: any, ...args: any[]) => unknown {
  return async function (this: any, ...args: any[]) {
    const result = typeof original === 'function'
      ? await original.apply(this, args)
      : await original?.handler.apply(this, args)
    extra.apply(this, args)
    return result
  }
}

/**
 * Builds the dock plugin. The Nuxt module passes `urls`, because Nuxt runs
 * Vite in middleware mode and Vite never learns the address.
 */
export function createUnlighthouseVitePlugin(options: UnlighthouseDevframeOptions = {}, urls?: () => readonly string[]): Plugin {
  let server: ViteDevServer | undefined
  const onChange: (() => void)[] = []
  const onClose: (() => void)[] = []
  const plugin = createPluginFromDevframe(createUnlighthouseDevframe(options, {
    urls: () => [
      ...(server?.resolvedUrls?.local ?? []),
      ...(server?.resolvedUrls?.network ?? []),
      ...(urls?.() ?? []),
    ],
    onChange: fn => onChange.push(fn),
    onClose: fn => onClose.push(fn),
  }))
  return {
    ...plugin,
    configureServer: chain(plugin.configureServer, (devServer: ViteDevServer) => {
      server = devServer
    }),
    hotUpdate: chain(plugin.hotUpdate, function (this: { environment?: { name: string } }) {
      // One audit per save: the client environment sees every browser-facing change.
      if (this.environment?.name === 'client')
        onChange.forEach(fn => fn())
    }),
    // Vite calls this when the dev server closes.
    closeBundle: chain(plugin.closeBundle, () => onClose.forEach(fn => fn())),
  } as Plugin
}

/**
 * The Unlighthouse devframe as a Vite plugin. Vite DevTools mounts it as a dock.
 *
 * ```ts
 * // vite.config.ts
 * import { unlighthouse } from '@unlighthouse/devframe/vite'
 *
 * export default defineConfig({
 *   devtools: true,
 *   plugins: [unlighthouse()],
 * })
 * ```
 */
export function unlighthouse(options: UnlighthouseDevframeOptions = {}): Plugin {
  return createUnlighthouseVitePlugin(options)
}

export default unlighthouse
