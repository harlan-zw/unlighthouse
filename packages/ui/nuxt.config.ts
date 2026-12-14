import { fileURLToPath } from 'node:url'
import { version as unlighthouseVersion } from '../unlighthouse/package.json'
import { iconAliasMap, iconBundleList } from './layers/design-system/shared/icons'

export default defineNuxtConfig({
  ssr: false,
  css: ['vue-sonner/style.css', '~/assets/css/brand.css', '~/assets/css/accessibility.css'],
  app: {
    head: {
      htmlAttrs: {
        lang: 'en',
      },
      link: [
        { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' },
        { rel: 'icon', href: '/favicon.ico', sizes: '32x32' },
        {
          rel: 'icon',
          type: 'image/png',
          href: '/icon-16x16.png',
          sizes: '16x16',
        },
        {
          rel: 'icon',
          type: 'image/png',
          href: '/icon-32x32.png',
          sizes: '32x32',
        },
        { rel: 'apple-touch-icon', href: '/apple-touch-icon.png', sizes: '180x180' },
        { rel: 'manifest', href: '/site.webmanifest' },
      ],
    },
  },
  // The UI is built on the canonical unlighthouse design-system layer: tokens,
  // fonts, motion, primitives, and @nuxt/ui theme all come from that layer.
  extends: ['./layers/design-system'],
  modules: [
    '@nuxt/ui',
    '@nuxtjs/color-mode',
    '@nuxt/icon',
    'nuxt-use-query',
  ],
  colorMode: {
    preference: 'system',
    fallback: 'dark',
    classSuffix: '',
  },
  icon: {
    aliases: iconAliasMap(),
    // packages/ui is a generated SPA. Pre-bundle known icons so reports render
    // without depending on runtime Iconify API requests; keep the remote provider
    // as a fallback for genuinely dynamic icon names such as country flags.
    clientBundle: {
      icons: iconBundleList(),
    },
    provider: 'iconify',
    serverBundle: false,
    collections: ['hugeicons', 'lucide'],
  },
  imports: {
    dirs: ['composables', 'lib'],
  },
  alias: {
    '@unlighthouse/contracts/logging': fileURLToPath(new URL('../contracts/src/logging/index.ts', import.meta.url)),
  },
  devtools: {
    enabled: false,
  },
  // In dev the UI runs on :3000 and the backend (`pnpm cli`) on :5678.
  // Point requests directly at the backend instead of proxying — Nuxt's
  // nitro devProxy drops the query string on some routes (`/api/history/list?site=…`
  // returns 404 through the proxy while the same request hits 200 direct).
  // Production builds get these URLs injected by the host at build time via
  // window.__unlighthouse_payload, so the override only applies in dev.
  runtimeConfig: {
    public: {
      unlighthouseVersion,
      unlighthouseApiUrl: process.env.NUXT_PUBLIC_UNLIGHTHOUSE_API_URL || 'http://localhost:5678/api',
      unlighthouseWsUrl: process.env.NUXT_PUBLIC_UNLIGHTHOUSE_WS_URL || 'ws://localhost:5678/api/ws',
    },
  },
  components: [
    {
      path: '~/components',
      extensions: ['vue'],
      pathPrefix: false,
    },
  ],
  // Allow extra dev-server hostnames (tailscale, ngrok, cloudflare tunnels…)
  // through Vite's allowedHosts check. Comma-separated env var so personal
  // hostnames stay out of the repo. Unset → Vite default (localhost only).
  vite: {
    build: {
      // Static report SPA: coalesce tiny per-component CSS & JS micro-chunks so
      // cold loads don't fan out 100+ HTTP requests on edge hosts.
      cssCodeSplit: false,
      rolldownOptions: {
        output: {
          codeSplitting: {
            minSize: 32_768,
            maxSize: 420_000,
            groups: [
              {
                name: 'vendor-reka',
                test: /node_modules\/(?:reka-ui|@vueuse|motion-v|vue-sonner)\//,
                priority: 25,
              },
              {
                name: 'vendor-ui',
                test: /node_modules\/(?:@nuxt\/ui|tailwind-variants|lucide-vue-next|@iconify)\//,
                priority: 20,
              },
              {
                name: 'vendor-core',
                test: /node_modules\/(?:vue|@vue|vue-router|zod|hookable|@tanstack)\//,
                priority: 15,
              },
              {
                name: 'unlighthouse-core',
                test: /packages\/(?:core|contracts)\//,
                priority: 10,
              },
            ],
          },
        },
      },
    },
    optimizeDeps: {
      exclude: ['@tanstack/vue-table', '@tanstack/table-core'],
      include: [
        '@vueuse/core',
        'reka-ui',
        'vue-sonner',
        'zod',
      ],
    },
    server: {
      allowedHosts: process.env.NUXT_DEV_ALLOWED_HOSTS
        ?.split(',')
        .map(h => h.trim())
        .filter(Boolean),
      proxy: {
        '/api/favicon': {
          target: (process.env.NUXT_PUBLIC_UNLIGHTHOUSE_API_URL || 'http://localhost:5678/api').replace(/\/api\/?$/, ''),
          changeOrigin: true,
        },
      },
    },
  },
  compatibilityDate: '2026-05-24',
})
