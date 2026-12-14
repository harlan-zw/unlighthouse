#!/usr/bin/env node
import { availableParallelism } from 'node:os'
import process from 'node:process'

process.env.UV_THREADPOOL_SIZE ??= String(Math.min(24, Math.max(4, availableParallelism())))

import('../dist/cli/mcp.mjs')
  .then(({ runMcp }) => runMcp())
  .catch((error) => {
    process.stderr.write(`[unlighthouse-mcp] ${error?.message ?? error}\n`)
    process.exitCode = typeof error?.exitCode === 'number'
      ? error.exitCode
      : 1
  })
