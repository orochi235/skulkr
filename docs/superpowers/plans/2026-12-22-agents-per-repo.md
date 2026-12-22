# Per-repo rows over the agents table: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Mike approved the spec and said to go straight
> through ("gogogo", 2026-12-22): execute natively, no plan review, commit each task.

**Goal:** a repository can override a stage's agents-table row, and the Agents tab shows which rows are its own.

**Spec:** [2026-12-22-agents-per-repo-design.md](../specs/2026-12-22-agents-per-repo-design.md). Layout A of
`../specs/assets/2026-12-22-agents-per-repo-layouts.html` (its font is a placeholder; open it in a browser) is the one picked.

## Constraints

- With no override anywhere, every run behaves as before. CLAUDE.md's parity list gets one line.
- One test file at a time here; several, or a typecheck, go through `onto do` after a commit.
- Tests must never read this machine's real overrides: `test/agentsSetup.ts` has to shut them off as it does
  `SKULKR_AGENTS`, for child processes too.

## Task 1: the lookup (`src/agentTable.mjs`, its `.d.mts`, `test/agentsSetup.ts`)

- `tenantAgentsPath(cfg, env)`: `<SKULKR_TENANT_AGENTS>/<cfg.name>.json` where that variable is set, else
  `<cfg.state>/agents.json`, else null (some callers pass no config). The setup file points the variable at a directory
  that does not exist.
- `tenantRowsOf(cfg)`: the good rows its file sets, delve's as `{ sources }`; a bad row is left out, so it falls through.
- `tableFor(cfg)`: `{ ...agentTable(), ...tenantRowsOf(cfg) }`. `agentRowOf`, `delveSourcesOf`, and `rowWith` read it in
  place of `agentTable()`.
- `machineScope(cfg)`: `cfg` marked so those three read the machine's table alone.
- `agentTable`'s cache holds one path; make it a map by path, or two files evict each other at every read.
- `removeAgentRows(stages, path)` for `unset`.
- Tests: the lookup order (command, repository, machine, built-in), a bad override falling through, a machine change
  reaching only stages not overridden, two tenants in one process kept apart, no config at all.

## Task 2: the command (`src/agentsCommand.mjs`, `bin/skulkr.mjs`, `src/cliHelp.mjs`)

- `agentsCommand(cfg, args, out, { tenant = null, tenants = [] })`. With `tenant`, reads and writes go to
  `tenantAgentsPath(cfg)` over `tableFor(cfg)`; without, to the machine's file under `machineScope(cfg)`.
- `bin` sets `tenant` only for `opts.tenant`. A config found in the working directory, `--config`, and `SKULKR_CONFIG` still
  give harness settings alone, so running inside a repository never changes the scope.
- `unset <stage…>` clears rows: a repository's back to the machine's, the machine's back to built in.
- `--json`: `stored` says the scope's own file sets the row; in a repository's scope each row also has `machine`, the
  machine's row (`{ sources }` for delve), and the listing has `tenant`. The machine's listing has `tenants`, each
  registered tenant's name with the stages it overrides; a tenant whose config will not load lists none.
- Tests: scope from inside a repository without `--tenant`, `set` starting from the row in force, a refusal by that
  repository's `codex.prices`, `unset` in both scopes, both JSON shapes.

## Task 3: the server (`dashboard/shared/routes.ts`, `dashboard/server/plugin.ts`, `dashboard/src/dataSource.ts`)

- `api/t/<name>/agents`, GET and POST, through `agentsArgsOf` with `--tenant <name>`; `?unset=fix,review` on both routes.
- An unregistered tenant has no `--tenant`, so it would reach the machine's table: refuse it (404).
- A repository's change rebuilds its saturation listing behind the answer, since prices follow delve's sources.

## Task 4: the tab (`dashboard/src/audits/AgentsTab.tsx`, `.module.css`, `dashPrefs.ts`, `laneStorage.ts`, `PrefsButton.tsx`)

- The `agents` group becomes one `block` leaf of a kind of its own, drawn through `PrefsForm`'s `renderers` by `AgentsTab`,
  which reads and writes the server itself. Drop `AGENT_PREFS`, `bindAgents`, and the per-field leaves, with a migration
  dropping their records.
- The scope switch lists the machine listing's `tenants`; the repository offered first is the one the page shows
  (`useTenantChoice`). It opens on All repos every time.
- A typed model is sent after `TYPED_MS` to the URL it was typed under, whatever the switch shows by then. A refusal shows
  the server's words in the tab and reads the table back.
- **Reset all** also POSTs `unset` for every stage to the machine's route, which it did field by field before.
- With no server (a snapshot), the built-in rows, disabled.
- Tests: marking, override on edit, undo, "weasel differs" switching scope, the late-sent model, a refusal, Reset all
  leaving a repository's rows. Then look at it in a real browser beside layout A.

## Task 5: docs

README "Agents" (its last sentence on a repository's own layer becomes how it works), dashboard/README.md, CLAUDE.md's
layout and parity lines, `docs/superpowers/specs/2026-12-21-agents-table-design.md`'s "not built now" line; cut the
handoff section.

## Review focus

Most likely to bite: a write from inside a repository landing in its scope, or the reverse; a hand-edited bad row; a
switch flipped mid-typing; an unregistered tenant writing the machine's table; a tenant whose config fails to load.
