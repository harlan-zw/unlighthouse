# v1 panel on shadcn

The panel described in `v1-panel.md` is rebuilt with shadcn components, Tailwind v4 and TanStack Router. Screens, routes, data, copy and behaviour stay as `v1-panel.md` describes them; only the component layer, styling and router change. Approved by the project owner on 2026-11-23.

## Decisions

- Replaces two decisions of `v1-panel.md`: "No new dependencies" and the hand-written palette in `styles.css`.
- shadcn preset `bIkeymG` (`bunx --bun shadcn@latest init --preset bIkeymG`): style `base-vega` (Base UI primitives, `@base-ui/react`), base colour `neutral`, CSS variables, icons `lucide-react`, font Inter (`@fontsource-variable/inter`), `menuColor: default`, `menuAccent: subtle`.
- No Vite. The preset's `--template vite` is not used; the dashboard stays a Bun HTML import. Tailwind runs through `bun-plugin-tailwind`: `bunfig.toml` `[serve.static] plugins` for `serve`, and the same plugin in `Bun.build` in `src/server/static-bundle.ts` and `scripts/build.ts`.
- `components.json` at the repo root, `tailwind.css` = `src/ui/styles.css`, aliases under `src/ui` (`@/components`, `@/components/ui`, `@/lib`, `@/hooks`), resolved by `tsconfig.json` `paths`. Generated files are adapted to the project rules (explicit `.ts`/`.tsx` imports, `import type`, strict TS 7, `exactOptionalPropertyTypes`, no comments).
- Router: `@tanstack/react-router`, code-based route tree, typed params and search (`url`, `device`, `site`, `base`, `head`, issue filters). Browser history for `serve`, hash history for the static export. `src/ui/router.tsx` is replaced; the old redirects stay.
- Dark is the default, `.dark` on `<html>`, theme toggle kept. Score, severity, new and fixed colours from `v1-panel.md` stay as extra CSS variables (`--score-good`, `--score-average`, `--score-poor`, `--severity-high`, `--severity-medium`, `--new`, `--fixed`) exposed through `@theme inline`; everything else uses the preset tokens.
- Dependencies are pinned exactly, `trustedDependencies` stays empty. Expected set: `tailwindcss`, `bun-plugin-tailwind`, `tw-animate-css`, `shadcn` (for `shadcn/tailwind.css`), `@base-ui/react`, `class-variance-authority`, `cn` (or `clsx` + `tailwind-merge`, whichever the preset's `utils.ts` uses), `lucide-react`, `@fontsource-variable/inter`, `@tanstack/react-router`. Nothing else without asking.

## Components

Add with `bunx --bun shadcn@latest add <name>`: `sidebar`, `button`, `badge`, `card`, `table`, `tabs`, `input`, `toggle`, `toggle-group`, `select`, `dropdown-menu`, `tooltip`, `progress`, `skeleton`, `separator`, `breadcrumb`, `collapsible`, `scroll-area`, `sonner` (copy feedback). Only what a screen uses.

- Shell: shadcn `Sidebar` (collapsible to icons, sheet on mobile) with the nav of `v1-panel.md` › Shell: brand, site + scan switcher (`DropdownMenu`), scan nav with counts (`SidebarMenuBadge`), site nav, running-scan dot, Agent access box in `SidebarFooter` (copy button, same text logic as today's `AgentBox`). Header: `SidebarTrigger`, `Breadcrumb`, status `Badge`, actions, theme toggle, mock/static pill.
- Tables (`Pages`, `Templates`, issue elements, `Links`, `Compare` rows, Home sites) use `Table` inside a horizontal scroll box.
- Category tiles are `Card`s; filter chips are `ToggleGroup`/`Select`; Compare tabs are `Tabs`; Templates row expansion is `Collapsible`; copy buttons use `Button` + `sonner` toast.
- Live scan: `Progress` for the steps, `Card` counters, the template dot grid and activity feed restyled with Tailwind.

## Keep

- `api.ts`, `hooks.ts`, `mock.ts`, `static.ts` data flow, `scope.tsx`, `format.ts`, `scores.ts`, `restart.ts`, `start-input.ts`: logic unchanged unless the router needs it.
- Every behaviour added since `v1-panel.md`: live scan auto-leaves to Issues 1.5 s after merge, "Copy for agent" on Issues and issue detail, remote MCP command in Agent access, rescan with stored options.
- `test/ui-mock.test.ts` and every other test pass unchanged in intent.

## Done when

- `bun run check` passes.
- `bun src/cli.ts serve` with `?mock` shows every screen (Home, site scans, live scan, Issues, issue detail, Templates, Pages, Links, page detail, Compare) in dark and light, with no console errors.
- `bun src/cli.ts export <scan>` output opens from disk with hash routing.
- 390 px wide: sidebar becomes a sheet, tables scroll inside their box, no horizontal page scroll.
- The old `styles.css` rules that no screen uses any more are gone.
