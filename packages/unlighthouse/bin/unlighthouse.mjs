#!/usr/bin/env node
import { availableParallelism } from 'node:os'
import process from 'node:process'

process.env.UV_THREADPOOL_SIZE ??= String(Math.min(24, Math.max(4, availableParallelism())))

import('../dist/cli/cli.mjs')
  .then(({ runCli }) => runCli())
  .catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
