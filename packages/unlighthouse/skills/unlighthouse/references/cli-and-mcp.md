# Unlighthouse v1 CLI and MCP Reference

## Projected CLI subcommands

Every visible registry command projects onto `unlighthouse <group> <command>`.
When stdout is not a TTY (or `--agent` is passed), output is newline-delimited JSON stamped with `$schema`. Pass `--no-agent` to force pretty JSON.

Shared context flags accepted by every subcommand:
- `--site <url>`: target site URL (must match the scan's `--site` so storage resolves to the same directory).
- `--root <path>`: project directory for `unlighthouse.config.ts` and `.unlighthouse/`.
- `--auditor <name>`: `riplh` (default), `local`, `psi`, `crux`, or `mock`.
- `--layer <layer>`: `auto` (default), `static`, `escalate`, or `browser` (`riplh` only).
- `--debug`, `-d`: verbose logs to stderr.
- `--agent` / `--no-agent`: toggle NDJSON output.

### Command groups

| Group | Subcommands | Key flags |
| --- | --- | --- |
| `scan` | `start`, `status`, `results`, `summary`, `meta`, `categories`, `current`, `rescanAll`, `delete`, `import` | `start`: `--site`, `--mode site\|page`, `--device mobile,desktop`, `--sampleSize`, `--maxRoutes`, `--categories`, `--auditor`. Others: `--scanId`, `--device`. |
| `pack` | `list`, `summaries`, `run` | `run`: `--scanId`, `--pack <name>`, `--device`, `--refresh`. `summaries`: `--scanId`, `--device`. |
| `route` | `get`, `audits`, `rescan` | `--scanId`, `--url <fullUrl>`, `--device`. `audits`: `--category`. `rescan`: `--auditor riplh\|local`, `--layer`. |
| `history` | `list`, `rescan`, `prune` | `list`: `--site`, `--device`, `--branch`. `prune`: `--maxScansPerSite`, `--maxAgeDays`, `--keepCiBaselines`, `--confirm`. Without `--confirm` it only previews. Send back the `confirm` text from the preview to delete the listed scans. |
| `compare` | `run`, `detail`, `markdown`, `findPrevious` | `--baseScanId`, `--currentScanId`. |
| `assert` | `evaluate` | `--scanId`, `--assertions '<json>'`, `--baselineScanId`. |
| `query` | `routes`, `sql` | `routes`: `--scanId`, `--device`, `--projection`, filters and sorting. `sql`: `--sql "<SELECT/WITH>"`, `--file <path>`, `--stdin`, or `--schema`, plus `--limit` (1 to 1000, default 100). Read-only SQLite/libSQL across all 8 tables (`sites`, `scans`, `scan_routes`, `pack_runs`, `comparisons`, `comparison_diffs`, `assertions`, `scan_crux`). Prints an ASCII table in TTY mode and NDJSON in `--agent` / non-TTY mode. |
| `sites` | `list` | Lists persisted sites under `.unlighthouse/`. |
| `skill` | `install`, `inspect` | Local CLI helper. Installs or checks the bundled Agent Skill (`--client claude\|codex\|all`, `--target <dir>`). |
| `meta` | `manifest`, `health`, `ready`, `auditors list` | Inspect schemas, runtime health, and available auditors. |

Subcommand flags accept both camelCase (`--scanId`, `--maxRoutes`, `--baseScanId`) and kebab-case (`--scan-id`, `--max-routes`, `--base-scan-id`).
An unknown flag, a left-over word, or a repeated single-value flag is an error (exit 2). Only the shared context flags can come before the subcommand name.
Write a boolean flag as `--flag`, `--no-flag`, or `--flag=false`. Repeat a list flag or separate its values with commas.

### Exit codes

- `0`: success.
- `1`: assertion failure, budget failure, failed audit in `unlighthouse-ci`, or runtime error.
- `2`: input validation error (`INPUT_INVALID`), such as an unknown or missing flag or an unknown subcommand.
- `9`: `ACTIVE_SCAN_CONFLICT` (another scan is running in the same host process).
- `64`: `SCAN_NOT_FOUND`.
- `66`: `PACK_NOT_FOUND` or `ROUTE_NOT_FOUND`.

## `unlighthouse-ci` flags

Run `unlighthouse-ci --help` for the full list. Key CI flags:

- `--site <url>`: target site URL.
- `--urls <paths>`: comma-separated relative paths (disables link crawling).
- `--include-urls <patterns>` / `--exclude-urls <patterns>`: path filters.
- `--device <list>`: `mobile`, `desktop`, or `mobile,desktop`.
- `--auditor <name>` / `--layer <layer>`: backend override.
- `--budget <1-100>`: minimum score percentage required per page.
- `--reporter <name>`: `jsonSimple` (default), `json`, `jsonExpanded`, `csvSimple`, `csv`, `csvExpanded`, `ndjson`, `agentSummary`, `lighthouseServer`, or `false`.
- `--build-static`: build a standalone static HTML dashboard in `outputPath`.
- `--compare [target]`: compare against `latest` (default), `<scanId>`, or `<branch>`; exits 1 on regression.
- `--compare-output <path>`: write the comparison Markdown summary to disk.
- `--no-assert`: disable configured `ci.assertions` (budgets still run).
- `--no-cache`: reset output directory before scanning.

## MCP server (`unlighthouse-mcp`)

Register in Claude Code or another MCP client:

```bash
claude mcp add unlighthouse -- npx -y -p unlighthouse@beta unlighthouse-mcp --site https://example.com
```

Flags: `--site <url>` (`-s`), `--root <path>` (`-r`), `--debug` (`-d`).
If `--site` is omitted, `unlighthouse-mcp` inspects `.unlighthouse/` and selects the site directory with the most stored scans.

MCP tool names replace `.` with `_` (26 exposed tools):
- Scan: `scan_start`, `scan_status`, `scan_results`, `scan_summary`, `scan_meta`, `scan_categories`
- Check: `pack_list`, `pack_summaries`, `pack_run`
- Route: `route_get`, `route_audits`, `route_rescan`
- Compare & Assert: `compare_run`, `compare_detail`, `compare_markdown`, `compare_findPrevious`, `assert_evaluate`
- Query, History, Sites, Meta: `query_routes`, `query_sql`, `history_list`, `history_prune`, `sites_list`, `manifest`, `health`, `ready`, `auditors_list`

A failed tool returns a result with `isError: true` and a JSON error envelope that names each rejected field. A tool rejects an unknown argument.
`history_prune` previews by default. To delete, repeat the call with the `confirm` text from the preview.

In MCP, `scan_start` returns immediately with `scanId`; poll `scan_status` until `status` is `complete`, then call `scan_summary` and `pack_summaries`.
