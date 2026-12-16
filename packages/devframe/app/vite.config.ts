import { fileURLToPath } from 'node:url'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'
import { bundledLicenses } from '../licenses'

// The panel SPA, served as the definition's `clientAssets`. `base: './'` keeps
// asset URLs relative, so one build works under any mount path.
export default defineConfig({
  base: './',
  root: fileURLToPath(new URL('.', import.meta.url)),
  plugins: [
    vue(),
    bundledLicenses(fileURLToPath(new URL('../dist/client', import.meta.url)), ['@fontsource-variable/hubot-sans', '@fontsource-variable/fira-code']),
  ],
  build: {
    outDir: fileURLToPath(new URL('../dist/client', import.meta.url)),
    emptyOutDir: true,
  },
})
