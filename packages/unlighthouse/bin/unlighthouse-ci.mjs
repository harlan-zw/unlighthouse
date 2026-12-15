#!/usr/bin/env node
import process from 'node:process'
import { tuneScanMemory } from './scan-runtime.mjs'

if (import.meta.main)
  tuneScanMemory()

import('../dist/cli/ci.mjs')
  .then(({ runCi }) => runCi())
  .then(
    code => process.exit(code),
    (error) => {
      console.error(error)
      process.exit(1)
    },
  )
