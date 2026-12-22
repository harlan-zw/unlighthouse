# Glossary

Scope: dashboard navigation and route grouping. Terms follow existing routes, contracts, and the requested Browse and Agents modes.

## Map

| Term | Parent | Source | Owner | Cardinality | Customer word |
| --- | --- | --- | --- | --- | --- |
| Site | Workspace | sites.list | Sites | Many | Site |
| Scan | Site | history.list | Scans | Many | Scan |
| Route family | Scan | `routeName` in scan.results | Scans | Many | Route family |
| Check | Workspace | pack.list | Scans | Many registered checks | Check |
| Browse | Workspace | Sidebar navigation | UI | One mode | Browse |
| Agents | Workspace | Agent setup page | UI | One mode | Agents |
| MCP | Agents | packages/mcp | MCP | One transport | MCP |
| Skill | Agents | SKILL.md instructions | UI | One setup | Skill |

Collisions: a Route family groups routes. A category groups audits.

## Terms

### Site
**Is:** a scan origin, identified in routes by host and port.
**Use for:** the registry and scan history for an origin.
**Never:** project when referring to a Site.
**Casing:** Site in headings, site in prose.

### Scan
**Is:** one run over selected URLs and devices, with an ID and stored results.
**Use for:** scan history, progress, and results.
**Never:** session when referring to a Scan.
**Casing:** Scan in headings, scan in prose.

### Route family
**Is:** a set of routes that match the same route definition, such as every blog post.
**Use for:** the group option and the column on the Routes page. A family groups routes only. It has no page or ranking of its own. Keep public field names (`routeName`, `templateGroups`) unchanged.
**Never:** template, template group, or category when referring to a Route family.
**Casing:** Route family in headings, route family in prose.

### Check
**Is:** a registered Unlighthouse analysis that inspects scan results and produces a check report.
**Use for:** UI check navigation, check summaries, and scan check pages. Keep internal command and route identifiers (`pack.list`, `pack.run`, `/packs/`) unchanged.
**Never:** plugin, or user-facing Pack when referring to a Check.
**Casing:** Check in headings, check in prose.

### Browse
**Is:** the mode for Sites, Scans, and Checks.
**Use for:** sidebar mode navigation.
**Never:** Explorer as a replacement mode label.
**Casing:** Browse.

### Agents
**Is:** the mode for local agent connection and guidance.
**Use for:** MCP and Skill setup.
**Never:** AI workspace as a replacement mode label.
**Casing:** Agents.

### MCP
**Is:** the local stdio server exposing Unlighthouse commands to agents.
**Use for:** unlighthouse-mcp setup.
**Never:** hosted endpoint when referring to this server.
**Casing:** MCP.

### Skill
**Is:** reusable agent instructions saved in SKILL.md.
**Use for:** the manual agent guidance setup.
**Never:** automatic installer when referring to this setup.
**Casing:** Skill in headings, skill in prose.

## Banned

Bans apply to user-facing labels. Internal command and route identifiers (`pack.list`, `pack.run`, `/packs/`) and existing Lighthouse audit names stay unchanged.

- Never use `Pack` or `Packs` in user-facing UI labels; use `Check` or `Checks`.
- Never use `entries` or `URL/device entries` for routes; use `routes`, `audited routes`, or `URLs` for URL-scoped metrics.

## Open questions

Terms outside dashboard navigation retain their existing meanings.
