import { defineConfig, mergeConfig } from 'vitest/config'
import root from '../../vitest.config'

export default mergeConfig(root, defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    testTimeout: 30_000,
  },
}))
