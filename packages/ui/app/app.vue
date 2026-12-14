<script setup lang="ts">
import { domAnimation, LazyMotion, MotionConfig } from 'motion-v'
import { ConfigProvider } from 'reka-ui'
import { Toaster } from 'vue-sonner'
import SidebarShell from '~/components/SidebarShell.vue'

const colorMode = useColorMode()
const route = useRoute()
const useIdFunction = () => useId()
// Keep the shell mounted when site, scan, and agent content changes layouts.
const primaryLayout = computed(() => ['default', 'site', 'scan'].includes(String(route.meta.layout || 'default')))

const themeColor = computed(() => colorMode.value === 'dark'
  ? '#07080A'
  : '#F2EFE8')

// On <html> so the DS compound selectors (.light.dashboard-theme / .dark.dashboard-theme)
// match alongside the color-mode class @nuxtjs/color-mode sets there.
useHead({
  htmlAttrs: { class: 'dashboard-theme' },
  meta: [
    { name: 'theme-color', content: themeColor },
  ],
})

usePageTitle()
</script>

<template>
  <ConfigProvider :use-id="useIdFunction">
    <LazyMotion :features="domAnimation">
      <MotionConfig reduced-motion="user">
        <UApp :tooltip="{ delayDuration: 0 }">
          <component :is="primaryLayout ? SidebarShell : 'div'">
            <NuxtLayout>
              <NuxtPage />
            </NuxtLayout>
          </component>
          <Toaster position="bottom-right" close-button :theme="colorMode.value === 'dark' ? 'dark' : 'light'" />
        </UApp>
      </MotionConfig>
    </LazyMotion>
  </ConfigProvider>
</template>
