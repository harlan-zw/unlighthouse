# Contributing to Unlighthouse

Thanks for contributing. This guide covers the repository conventions, layout, and development workflow.

## Philosophy

**Match existing patterns before adding new ones.** Unlighthouse is a monorepo with strict package boundaries. Default to the existing package placement, module shape, naming, and dependency direction unless you have a clear architectural or DX reason to deviate. Explain any intentional deviation in your pull request description.

This applies to:

- Package placement (`contracts`, `core`, `unlighthouse`, `ui`, `mcp`, `cloudflare`, `lighthouse-runtime`, `lighthouse-container`, `github-action`).
- Public API surface: extend existing hooks, options, or composables instead of adding parallel ones.
- File organization within a package: colocate with siblings instead of creating new top-level folders.
- Dependencies: check the pnpm catalog in `pnpm-workspace.yaml` before adding a package.

## UI Work

Read [`DESIGN.md`](./DESIGN.md), [`COPY.md`](./COPY.md), and [`GLOSSARY.md`](./GLOSSARY.md) before writing Vue or editing UI strings.

- [`DESIGN.md`](./DESIGN.md) owns the design system: light and dark support through semantic `--ui-*` tokens, `Ui*` design-system wrappers instead of raw `U*` primitives, `tabular-nums` / `.numerals-display` for numeric readouts, and `font-mono` with `truncate` and `UiTooltip` for URLs, routes, and selectors.
- [`COPY.md`](./COPY.md) owns reused UI labels, empty states, error strings, and banned phrasing.
- [`GLOSSARY.md`](./GLOSSARY.md) owns product nouns (`Site`, `Scan`, `Pack`, `Browse`, `Agents`, `MCP`, `Skill`).

If a design rule or canonical string is missing or outdated, update the corresponding spec file in the same pull request.

## Repo Layout

```text
packages/
  contracts/            Zod schemas, command registry, port interfaces, Pack contract
  core/                 Scan engine, auditors, crawlers, storage, API handlers, built-in packs
  unlighthouse/         CLI host (bins: unlighthouse, unlighthouse-ci, unlighthouse-mcp)
  ui/                   Nuxt 4 SPA dashboard (light and dark; see DESIGN.md)
  mcp/                  MCP server preset for AI agents
  cloudflare/           Cloudflare Workers preset (D1, R2, Durable Objects, Workflows)
  lighthouse-runtime/   On-demand English Lighthouse and Puppeteer runtime assets
  lighthouse-container/ Generic OCI image and server for remote CDP Lighthouse runs
  github-action/        Composite GitHub Action wrapping unlighthouse-ci
apps/
  cloudflare/           Maintained Worker deployment (entrypoint and Wrangler config)
docs/                   Nuxt-powered documentation site (unlighthouse.dev)
test/                   Cross-package integration and treeshake tests
```

Dependency direction is acyclic:

```text
contracts              (peer: zod)
   ^
   +-- core            (optional peers: lighthouse, puppeteer-core, unstorage)
          ^
          +-- ui                         (contracts client + core/api/static-client)
          +-- mcp                        (optional peer: @modelcontextprotocol/sdk)
          +-- cloudflare, unlighthouse, lighthouse-container
```

Cross-package contracts live in `@unlighthouse/contracts`. Do not import internal modules from sibling packages.

## Packs

A Pack pairs targeted Lighthouse audits with a reconciler that outputs a typed report. Built-in packs live in `packages/core/src/packs/`, their contract lives in `packages/contracts/src/packs/`, and `@unlighthouse/core/packs/nuxt` serves as the opt-in reference pack.

When adding a built-in pack:

- Add `packages/core/src/packs/<name>.ts` with the reconciler and `Pack` definition, plus the Zod report schema in `packages/contracts/src/packs/`.
- Register it in `packages/core/src/packs/index.ts` under `builtInPacks`.
- Verify that the generated dashboard tab renders from `pack.list` metadata using `GenericPackReport.vue`, or add a dedicated widget under `packages/ui/app/features/scan/components/packs/` and register it in `packages/ui/app/pages/sites/[siteId]/scans/[scanId]/packs/[pack].vue`.
- Verify against a live scan with `curl -X POST :5678/api/pack/run -d '{"scanId":"...","pack":"<name>"}'`.

Third-party packs publish as `@unlighthouse-pack/<name>` and are passed through `unlighthouse.config.ts` (`packs`) or `createUnlighthouseHost({ packs })`. Opt-in first-party packs use a dedicated `@unlighthouse/core/packs/<name>` subpath without joining `builtInPacks`.

## Workflow

1. **Fork and branch** off `main` (`0.x` is the v0 branch).
2. **Install**: `pnpm i` (requires Node `>= 24.13.1` and pnpm `11`).
3. **Build packages**: run `pnpm build:pkg` once before running `pnpm cli`. The CLI host spawns worker threads against compiled artifacts that cannot be stubbed.
4. **Run the dev loop**:
   - Terminal A: `pnpm cli --site https://example.com --no-open` starts the backend on `:5678`.
   - Terminal B: `cd packages/ui && pnpm dev` runs Vite HMR on `:3000`, targeting the backend via `runtimeConfig.public.unlighthouseApiUrl`.
   - After backend changes: stop Terminal A, run `pnpm --filter @unlighthouse/core run build` (or `pnpm build:pkg`), and restart `pnpm cli`.
   - UI changes reload via Vite HMR.
5. **Keep changes focused**: one concern per pull request.
6. **Verify**:
   - `pnpm lint`
   - `pnpm typecheck`
   - `pnpm test` (write a failing test first for bug fixes)
   - `pnpm test:published` after a change to `exports`, dependencies or public types. It installs each package without the workspace. Run `pnpm build:pkg` first.
7. **Commit** with Conventional Commits (`feat:`, `fix:`, `refactor:`, `docs:`, `chore:`), scoped where useful (`feat(ui):`, `feat(packs):`, `fix(core):`).
8. **Open a pull request** against `main` describing what changed, why, and any pattern deviations.

### Stub mode (`pnpm stub`)

`pnpm stub` uses obuild `--stub` to re-export `dist/*.mjs` directly from `src/*.ts` for typechecks and tests across packages. Do not use stub mode with `pnpm cli` because worker threads cannot load `.ts` re-exports directly; run `pnpm build:pkg` instead.

## Code Style

- Write functional TypeScript; avoid classes.
- Let unrecoverable errors propagate; prefer `.catch()` over `try`/`catch`.
- Remove unused compatibility shims instead of keeping fallbacks.
- Avoid dynamic imports unless needed for treeshaking.
- For Vue, use reactive prop destructuring, array `defineEmits`, and VueUse composables over raw browser APIs.
- ESLint (`pnpm lint`) is the source of truth for formatting and lint rules.

## Tests

- Unit tests sit next to source files (`*.test.ts`).
- Cross-package, CLI, and treeshake tests live in `test/`.
- Bug fixes start with a failing test.
- New features cover the happy path and at least one edge case.

## Docs

Documentation lives in `docs/`. Update affected pages in the same pull request whenever public APIs, CLI flags, or config options change. Run `pnpm docs` to preview locally.

## Issues

When reporting a bug, include:

- Unlighthouse version and Node.js version.
- Minimal reproduction URL or repository.
- Full CLI output with `--debug`.

For feature requests, describe the use case before the proposed API.

## Releases

Maintainers run `pnpm release`. Contributors do not need to bump package versions or update changelogs.

## Questions

Join [Discord](https://discord.gg/275MBUBvgP) for help, or open a GitHub Discussion for design questions.
