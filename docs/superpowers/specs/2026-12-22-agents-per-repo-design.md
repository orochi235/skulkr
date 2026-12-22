# Per-repo rows over the agents table (2026-12-22)

## Why

Mike, 2026-12-21: "we'll want per-repo config eventually, but rarely, and overriding global in those cases". Then,
2026-12-22: "inherited settings should be distinguishable from per-repo settings in that modal somehow". The
[agents table](2026-12-21-agents-table-design.md) left room for this: one more lookup ahead of the machine's.

## Goals and non-goals

- A repository can run a stage on its own harness, model, and effort. Every stage it does not override follows the
  machine's table, later changes to it included.
- The Agents tab shows at a glance which rows are the repository's own.
- With no override anywhere, every run behaves as it does now.
- Not included: overriding one field of a row, overrides per area, or putting the choice back in a committed config.

## Approaches

Mike picked A from clickable mockups of all three.

- **A. One table with a scope switch (picked).** Shows exactly what a repository runs, with room for long model names
  and delve's sources. The cost is a mode, so an edit can land in the wrong scope.
- **B. The machine's table, a repository's exceptions listed under it.** No mode, but the exceptions fall below the fold
  and what a repository runs has to be pieced together from two lists.
- **C. Both side by side.** No mode and both values in view, but tight for model names and delve's two sources.

## Storage and lookup

- Overrides live in `<state>/agents.json`, beside `limits.json` and `stops.json`, in the machine table's shape and
  holding only the stages overridden. Like the machine's, it is read at each use once it changes.
- Lookup order for a stage: the command's own (`--sources`, `--matcher`), the repository's row, the machine's, the
  built-in. A bad row falls through to the next.
- An override replaces the whole row, since a harness from one table and a model from another may not go together.
  Delve's is its whole list of sources.
- An override equal to the machine's row stays an override until it is cleared.
- Every reader goes through this lookup: `agentRowOf`, `delveSourcesOf`, and `rowWith`, which searches the merged table.

## Command

- `--tenant <name>` puts `skulkr agents`, `set`, and `sources` in that repository's scope. The listing marks its own
  rows and shows the machine's row beside each.
- `skulkr agents unset <stage> --tenant <name>` clears an override.
- Without `--tenant` they read and write the machine's table, wherever they are run. Being in a repository's directory
  never changes the scope.
- `set` in a repository's scope starts from the row it runs now, and refuses what that repository's config cannot run
  (Codex on a model its `codex.prices` does not price, say).
- `--json` gives each row with whether it is the repository's own and the machine's row, and, for the machine's table,
  which tenants override each stage.

## Agents tab

- A switch at the top right: **All repos**, or one repository, starting at the tenant shown. The dialog opens on
  All repos each time, so editing a repository is always deliberate.
- **All repos:** the table as it is now. A stage some repository overrides says so ("weasel differs"), and clicking the
  name switches to it.
- **One repository:** an inherited row is dashed and gray. An overridden row is solid with an accent edge, and shows the
  machine's row and an undo button, which clears the override. Editing an inherited row overrides it.
- The difference is never color alone: the border style, the edge, and the undo button carry it too.
- **Reset all** resets the machine's table, as now, and leaves repositories' overrides alone.
- The server takes a repository's reads and writes at `api/t/<name>/agents`, beside its lanes and gates.

## Left to the builder

- How the tab is drawn. The prefs kit marks inheritance per field and this needs it per row, so it is likely a component
  of the dashboard's own in that pane, using the kit's controls.
- A half-typed model waits for typing to stop before it is sent, as now, and goes to the scope it was typed in even if
  the switch moves meanwhile.

## Tests

The lookup order, a bad override falling through, a machine change reaching only stages not overridden, two tenants'
overrides kept apart in one process, the command's scope (including run from inside a repository without `--tenant`) and
`unset`, the server route, and the tab: marking, override on edit, undo, and the late-sent model. README "Agents" and
CLAUDE.md's parity list change with it.
