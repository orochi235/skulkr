# One agents table, and a prefs pane to edit it (2026-12-21)

## Why

Mike, 2026-12-21: "also can we make a new prefs pane where you can choose which agent runs each stage of the pipeline?
and then everything should draw from that one prefs table". Asked what a stage's choice covers, where the table
applies, and what becomes of the config keys, he picked harness, model, and effort per stage, **one table for all
projects**, and "config seeds it, then gone". Then, mid-turn: "we'll want per-repo config eventually, but rarely, and
overriding global in those cases".

The slots work (2026-12-20, [agent slots](2026-12-20-agent-slots-design.md)) gave each stage a harness slot. Today the
choice is still spread over each project's config:

| What | Where today |
|---|---|
| a stage's harness | `agents.<stage>`, else `agent` (by role), else `saturate.matcher` (fold), else a fixed legacy value |
| a delve's harnesses | `saturate.sources` (a list a delve pools), overridden per tenant by `limits.json`'s `delveSources` (the Runs tab) and per command by `--sources` |
| a stage's model | `claude.models` or `codex.models`, along the stage's chain (`stages.mjs`'s `settingOf`; `ledgerMatch` for fold) |
| a stage's effort | `claude.effort` or `codex.effort`, along the same chain |

## What every tenant runs today

Read through each tenant's loaded config on 2026-12-21 (weasel, blits, windease, perch, astv): **all five agree**, so
the table seeded from them changes no tenant's behavior.

| Stage | Harness | Model | Effort |
|---|---|---|---|
| review, fix, repair, conflict, scanVerify, scanProve, triage | claude | opus | medium |
| match, categorize | claude | haiku | (none) |
| fold, causes | claude | opus | (none) |
| delve | sources `[codex]` | gpt-6.2-sol (codex's `review`) | (none) |
| scan | lmstudio | (the `lmstudio` block's) | — |

## Design

- **The table** is one JSON file per machine: `~/.config/skulkr/agents.json`, its path overridable by `SKULKR_AGENTS`
  (as `SKULKR_ACCOUNTS` does for `accounts.json`). Shape: `{ "<stage>": { "harness": "claude", "model": "opus",
  "effort": "medium" }, …, "delve": { "sources": [{ "harness": "codex", "model": "gpt-6.2-sol" }] } }`. A stage missing
  from the file takes the built-in default row (the table above), so an absent file runs as today. Scan stays on
  LM Studio and is not in the table.
- **Read at every use**, as `stops.json` is (`liveStops`), so a drain or the service already going takes a change at its
  next job.
- **One resolver**: `agentRowOf(cfg, stage) → { harness, model, effort }` (and `delveSourcesOf(cfg)` for delve's list).
  `harnessNameOf`, `claude.mjs`, `codex.mjs`, `scourSession.mjs`, `lanes.mjs`, `scourPrice.mjs`, and `saturateJobs.mjs`
  read through it. The stage chains stay for `budget` and `cacheTtl`, which are not in the table.
- **Per-repo override, later and rare**: the resolver takes the row from a repo layer first where one exists, the global
  table otherwise. Not built now; shape the resolver so a repo layer is one lookup in front of the global one.
- **Config keys go**: `agent`, `agents`, `saturate.matcher`, `saturate.sources`, `claude.models`, `claude.effort`,
  `codex.models`, `codex.effort`. `loadConfig` refuses each with a message naming the table and `skulkr agents`. Take
  them out of the five tenants' configs and `examples/weasel.config.mjs` (all set only `claude.models` and
  `claude.effort`, to the values the table seeds). `limits.json`'s `delveSources` and the Runs tab's sources control go
  too: delve's sources are the table's.
- **Per-command flags stay**: `--sources` and `--matcher` override the table for that one command; nothing stores them.
- **Command**: `skulkr agents` lists the table; `skulkr agents set <stage> [--harness H] [--model M] [--effort E]`
  and `skulkr agents sources <harness…>` write it; `--json` for the dashboard. Refuses an unknown stage or harness, a
  harness the stage's kind cannot run (`problemFor`), and scan.
- **Dashboard**: a new **Agents** tab in the prefs dialog, one row per stage in pipeline order (delve, review, match, fold,
  triage, fix, repair, conflict, then causes, categorize, scanVerify, scanProve): a harness choice, a model, and an effort.
  Stored on the server like the Runs and Stop gates tabs (`laneStorage.ts`), but machine-wide, not the tenant shown's.
- **Parity**: weasel's runs are unchanged, since the seeded table holds what its config gave. CLAUDE.md's parity list
  gets one line.

## Tests

The resolver (defaults, a file's row, a partial row, a bad row falling back), `loadConfig` refusing each removed key,
`skulkr agents` set and refuse, each harness reading its model and effort from the table, the dashboard tab's storage.
Tests point `SKULKR_AGENTS` at a temp file; those that set `agents` or `saturate.sources` in a test config move to it.
