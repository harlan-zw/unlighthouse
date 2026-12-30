# @unlighthouse/mcp

Local [Model Context Protocol](https://modelcontextprotocol.io) server projecting the Unlighthouse command registry. MCP clients (Claude Code, Claude Desktop, Continue, Cursor, Zed) use it to run whole-site Lighthouse scans, read scan history, run packs, and compare scans.

The published binary is `unlighthouse-mcp`, shipped with the [`unlighthouse`](https://www.npmjs.com/package/unlighthouse) npm package. This workspace package implements the MCP projection layer; end users do not install `@unlighthouse/mcp` directly.

## Install

Run `unlighthouse-mcp` on demand with `npx`:

```bash
npx -y unlighthouse-mcp --site https://example.com
```

Or install `unlighthouse` globally:

```bash
npm install -g unlighthouse
unlighthouse-mcp --site https://example.com
```

## Configure

### Claude Code

Register the local MCP server with `claude mcp add`:

```bash
claude mcp add unlighthouse -s user \
  -- npx -y unlighthouse-mcp --site https://example.com
```

Or add it to `~/.claude.json`:

```jsonc
{
  "mcpServers": {
    "unlighthouse": {
      "command": "npx",
      "args": ["-y", "unlighthouse-mcp", "--site", "https://example.com"]
    }
  }
}
```

### Claude Desktop, Cursor, and Zed

Add the same `mcpServers` JSON block to your client's configuration file. Supported CLI flags:

- `--site <url>` (`-s`): Site URL to point storage at. When omitted, the server auto-discovers any `.unlighthouse/<host>/` directory in CWD that already has scans on disk.
- `--root <path>` (`-r`): Working directory override (useful for global installs).
- `--debug` (`-d`): Write verbose diagnostic logs to stderr.

## Tools

Tools are projected from [`@unlighthouse/contracts/commands`](../contracts/src/commands/index.ts). Tool names replace `.` with `_` (for example, `scan.start` becomes `scan_start`). Live-session control commands and commands that delete at once are excluded via `mcp: { hidden: true }`. `history_prune` can delete, so it previews first and needs the preview's `confirm` text.

| Group   | Tools                                                                                      |
| ------- | ------------------------------------------------------------------------------------------ |
| Scan    | `scan_start`, `scan_status`, `scan_results`, `scan_summary`, `scan_meta`, `scan_categories` |
| Route   | `route_get`, `route_audits`, `route_rescan`                                                |
| History | `history_list`, `history_prune`                                                            |
| Compare | `compare_run`, `compare_detail`, `compare_markdown`, `compare_findPrevious`                |
| Assert  | `assert_evaluate`                                                                          |
| Pack    | `pack_run`, `pack_list`                                                                    |
| Query   | `query_routes`                                                                             |
| Meta    | `manifest`, `health`, `ready`, `auditors_list`                                             |
| Sites   | `sites_list`                                                                               |

Call `manifest` or inspect [`packages/contracts/src/commands/`](../contracts/src/commands/) for full input and output schemas.

## Example session

```text
You: Scan https://example.com and find the worst performance routes.

Claude: [calls scan_start with { site: "https://example.com" }]
  [polls scan_status until complete]
  [calls scan_summary with { scanId: "<id>" }]
  [calls pack_run with { pack: "cwv", scanId: "<id>" }]

  Worst LCP routes:
    /products/featured: 4.8s
    /blog/long-post: 4.2s
    /search?q=...: 3.9s

  Want a diff against the previous scan to check for regressions?

You: Yes.

Claude: [calls compare_findPrevious + compare_markdown]
  Regression detected vs prior scan: LCP on /products/featured rose from 1.8s to 4.8s.
```

## How it works

`projection.ts` iterates the command registry, converts each visible command's Zod input schema to JSON Schema, and registers it as an MCP tool. On tool call, it executes the command handler with a per-request `HandlerCtx`. If a handler returns an async iterable and the request includes `_meta.progressToken`, chunks emit as `notifications/progress` messages; otherwise chunks are collected into a JSON array.

The projection sends each command's `effect` as MCP annotations, so a client can tell a read from a deletion.

A failed command returns a tool result with `isError: true` and the JSON error envelope as text. Clients show a result to the model, so the model can read which field to correct. Only an unknown tool is a protocol error (`MethodNotFound`).

## License

MIT.
