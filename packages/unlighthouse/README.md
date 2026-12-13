# unlighthouse

Scan your entire website with Google Lighthouse 13. This package bundles the Node.js host, CLI, CI runner, MCP server, and web dashboard.

Requires Node.js `>= 24.13.1`.

## Binaries

The `unlighthouse` package ships three executables:

- `unlighthouse`: interactive CLI and local dashboard server
- `unlighthouse-ci`: CI runner for score budgets, assertions, scan diffs, and static or file exports
- `unlighthouse-mcp`: stdio MCP server for AI agents

## Quick Start

```bash
# Interactive CLI and dashboard
npx unlighthouse@beta --site https://example.com

# CI run with a score budget
npx -p unlighthouse@beta unlighthouse-ci --site https://example.com --budget 80

# Local MCP server for AI agents
npx -y -p unlighthouse@beta unlighthouse-mcp --site https://example.com
```

## Installation

```bash
# Project dev dependency
pnpm add -D unlighthouse@beta
# or npm
npm install --save-dev unlighthouse@beta

# Global install
npm install -g unlighthouse@beta
```

## Usage

### Interactive CLI

```bash
# Basic scan
unlighthouse --site https://example.com

# Desktop mode with debug logs
unlighthouse --site https://example.com --desktop --debug

# Explicit config file
unlighthouse --config-file unlighthouse.config.ts
```

### CI Integration

```bash
# Enforce a minimum score across all categories
unlighthouse-ci --site https://example.com --budget 85 --reporter json
```

### MCP Server

```bash
# Add to Claude Code
claude mcp add unlighthouse -- unlighthouse-mcp --site https://example.com
```

### Programmatic Usage

```ts
import { createUnlighthouseHost } from 'unlighthouse'

const host = await createUnlighthouseHost({
  userConfig: {
    site: 'https://example.com',
    debug: true,
  },
  behavior: { ws: null },
})

const crawl = await host.start()
const { scanId, summary } = await crawl.done
console.log(scanId, summary.completed, summary.failed)

await host.close?.()
```

## Configuration

Create `unlighthouse.config.ts`:

```ts
import { defineUnlighthouseConfig } from 'unlighthouse/config'

export default defineUnlighthouseConfig({
  site: 'https://example.com',
  scanner: {
    device: 'desktop',
    throttle: false,
  },
  lighthouseOptions: {
    onlyCategories: ['performance', 'accessibility'],
  },
})
```

## Documentation

- [Installation Guide](https://unlighthouse.dev/guide/getting-started/installation)
- [CLI Integration](https://unlighthouse.dev/integrations/cli)
- [CI Integration](https://unlighthouse.dev/integrations/ci)
- [MCP Integration](https://unlighthouse.dev/integrations/mcp)
- [API Reference](https://unlighthouse.dev/api-doc)
- [Configuration Reference](https://unlighthouse.dev/api-doc/config)

## License

MIT License
