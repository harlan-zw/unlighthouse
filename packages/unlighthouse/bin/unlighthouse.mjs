#!/usr/bin/env node
import process from 'node:process'
import { tuneScanMemory } from './scan-runtime.mjs'

if (import.meta.main && (!process.argv[2] || process.argv[2].startsWith('-')))
  tuneScanMemory()

import('../dist/cli/cli.mjs')
  .then(({ runCli }) => runCli())
  .catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
