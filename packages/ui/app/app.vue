<script setup lang="ts">
import { domAnimation, LazyMotion, MotionConfig } from 'motion-v'
import { ConfigProvider } from 'reka-ui'
import { Toaster } from 'vue-sonner'
import { faviconApiBaseKey } from '../layers/design-system/app/utils/favicon-fallback'

const colorMode = useColorMode()
const { baseURL } = useRuntimeConfig().app
const useIdFunction = () => useId()

const themeColor = computed(() => colorMode.value === 'dark'
  ? '#07080A'
  : '#FFFFFF')

// On <html> so the DS compound selectors (.light.dashboard-theme / .dark.dashboard-theme)
// match alongside the color-mode class @nuxtjs/color-mode sets there.
useHead({
  htmlAttrs: { class: 'dashboard-theme' },
  meta: [
    { name: 'theme-color', content: themeColor },
  ],
  // Same keys as `app.head` in nuxt.config, so these replace the root-relative links once the base URL is known.
  link: [
    {
      key: 'favicon-svg',
      rel: 'icon',
      type: 'image/svg+xml',
      href: `${baseURL}favicon.svg`,
    },
    {
      key: 'favicon-ico',
      rel: 'icon',
      href: `${baseURL}favicon.ico`,
      sizes: '32x32',
    },
    {
      key: 'icon-16',
      rel: 'icon',
      type: 'image/png',
      href: `${baseURL}icon-16x16.png`,
      sizes: '16x16',
    },
    {
      key: 'icon-32',
      rel: 'icon',
      type: 'image/png',
      href: `${baseURL}icon-32x32.png`,
      sizes: '32x32',
    },
    {
      key: 'apple-touch-icon',
      rel: 'apple-touch-icon',
      href: `${baseURL}apple-touch-icon.png`,
      sizes: '180x180',
    },
    { key: 'manifest', rel: 'manifest', href: `${baseURL}site.webmanifest` },
  ],
})

provide(faviconApiBaseKey, getRuntimeFaviconBase())

usePageTitle()
</script>

<template>
  <ConfigProvider :use-id="useIdFunction">
    <LazyMotion :features="domAnimation">
      <MotionConfig reduced-motion="user">
        <UApp :tooltip="{ delayDuration: 0 }">
          <!-- Outside the layouts, so the shell stays mounted between them. -->
          <AppShell>
            <NuxtLayout>
              <NuxtPage />
            </NuxtLayout>
          </AppShell>
          <Toaster position="bottom-right" close-button :theme="colorMode.value === 'dark' ? 'dark' : 'light'" />
        </UApp>
      </MotionConfig>
    </LazyMotion>
  </ConfigProvider>
</template>
