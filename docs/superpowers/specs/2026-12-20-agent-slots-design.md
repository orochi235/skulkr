# One agent slot per stage, and Gemini as a harness (2026-12-20)

## Why

Mike, 2026-12-20: "each stage should have a slot where you specify an agent/harness. most already do but let's formally
generalize that", and "gemini should be an option too." Today a stage's harness is set in four different ways, and
several stages borrow another's:

| Stage | Harness today |
|---|---|
| round review | `agent.review` (`agent` is `'claude'` or `{ review, match, fix }`) |
| round match | `agent.match` |
| fix, repair, conflict repair | `agent.fix` (`agentRoleOf` maps `repair` to `fix`; conflict runs as `fix`) |
| delve review | `saturate.sources`, a list a delve pools |
| fold (ledger matcher) | `saturate.matcher` |
| scan | LM Studio, fixed (`lmstudio.mjs`) |
| scan verify, prove | Claude, forced (`scanJudge.mjs`'s `judgeConfigOf`) |
| causes | the ledger matcher's agent and model (`ledgerMatchConfigOf`), through `askModel.mjs` |
| categorize | `match`'s agent, through `askModel.mjs` |
| triage | none yet ([triage design](2026-12-20-triage-stage-design.md)) |

This is the first of two pieces, in Mike's order: slots first, then triage plugs in as one more stage.

## Goals

- One config map, `agents: { <stage>: '<harness>' }`, with a slot for every stage above.
- Per-stage model, effort and budget keyed by the same stage names.
- A third harness, `gemini`, the Gemini CLI, beside `claude` and `codex`.
- Every config that works today runs exactly as today (CLAUDE.md "Rules": weasel at parity).

## Non-goals

- Changing any default harness. Defaults reproduce today's choices.
- Moving delves off their source list. `saturate.sources` stays a list (a delve pools several sources); it is the delve
  stage's slot, and `gemini` becomes a legal source in it.
- Making LM Studio run tool-using stages. It stays scan's harness only; `agents.scan` may name only `lmstudio`.

## Approaches

1. **A stage map with fallbacks (chosen).** `agents.<stage>` wins; absent, the key the stage reads today. One resolver,
   `agentFor(cfg, stage)`, replaces `agentFor(cfg, role)` and `agentRoleOf`.
2. **Rename every key at once** (drop `agent`, `saturate.matcher`). Cleaner config, but breaks every project's config,
   weasel's and blits' and windease's included, for no behavior change. Rejected.
3. **Keep roles, add more roles.** Leaves stages borrowing roles, which is what Mike asked to end. Rejected.

## Design

### Stages

`src/agent/stages.mjs` replaces `roles.mjs`:

```js
export const STAGES = ['review', 'delve', 'match', 'fold', 'fix', 'repair', 'conflict', 'scanVerify', 'scanProve',
  'causes', 'categorize', 'scan']; // triage joins with its own plan
```

Each stage has a **kind**, which decides what a harness must offer it:

| Kind | Stages | Needs |
|---|---|---|
| `review` | review, delve, scanVerify | reads the tree; Bash; no edits |
| `answer` | match, fold, causes, categorize | no tools |
| `edit` | fix, repair, conflict, scanProve | edits and commits |
| `read` | triage | reads the tree, `git log`/`show`/`blame`; no edits |
| `scan` | scan | an HTTP model (LM Studio) |

A harness's `line(cfg, stage, …)` sets its flags by kind (today's `roleFlags` by role), and its models, effort and
budget by stage.

### Resolving a stage's harness

`agentFor(cfg, stage)`:

1. `cfg.agents?.[stage]`, if set.
2. Today's key: `saturate.matcher` for `fold`; `'lmstudio'` for `scan`; `agent` (string, or its object's `review` /
   `match` / `fix`) for the others, by the role each borrows today: repair and conflict take `fix`'s; scanVerify and
   scanProve take `claude` (corrected 2026-12-20: they were forced onto Claude, not `review`'s); causes takes
   `fold`'s (corrected: it ran as the ledger matcher); categorize takes `match`'s; triage takes `match`'s harness
   (*my call*: it reads like a matcher and rules; with a `read` kind it gets tools whatever the harness).
3. `'claude'`.

`delve` resolves to its list: `saturate.sources`, or the lanes' `delveSources`, or a cut's own, as today.

`requireAgents` checks every stage's harness can run its kind (`problemFor(cfg, stage)`), so a bad config fails before
spending anything, as today.

### Per-stage settings

Each harness's block keys models and effort by stage, falling back by the same chain:
`claude.models.repair` → `claude.models.fix`; `codex.models.scanVerify` → `codex.models.review`; and so on. `budget`
gains a key per stage, falling back the same way (`budget.repair` → `budget.fix`); today's `budget.ledgerMatch` is
`fold`'s. A brief belongs to its stage as now (`briefs.<name>`); `BRIEF_ROLE` becomes `BRIEF_STAGE`.

### Gemini

`src/agent/gemini.mjs`, a third harness in the agent interface (`src/agent/index.mjs`'s contract):

- `line`: `gemini -p` on the prompt file (or stdin), `--model <gemini.models[stage]>`, `--output-format stream-json`,
  through a progress filter (`src/geminiProgress.mjs`, as `codexProgress.mjs` is Codex's) that writes `skulkr:` lines
  and the result file; tool access by kind: `review`/`read` an allowlist of read and search tools plus shell,
  `edit` `--approval-mode yolo` in the job's worktree, `answer` no tools; stopped by an alarm before the runner's
  timeout, as the others are.
- `resultOf`: reply, tokens and turns from the stream's final stats; `costUsd` from `gemini.prices[model]`, as Codex
  prices from `codex.prices` (the CLI reports no dollars). No budget flag exists, so `budgetHit` is always false and the
  alarm is the only cap (*builder: confirm against the installed CLI; it is not installed on this machine*).
- `instructions: 'GEMINI.md'`, `coAuthor` a Gemini address, `limitResetOf` from its quota error's text.
- `problemFor`: refuses a stage whose model `gemini.models` does not name, and the `scan` kind.
- Config: `gemini: { models: {…}, prices: {…}, effort?: {…} }`, empty by default, so naming `gemini` without models
  fails `requireAgents` with what to set.
- Delves: `gemini` a legal source in `saturate.sources`; its brief via `gemini.briefs`, as `codex.briefs`.

Installing the CLI and signing it in is Mike's to do; the adapter's tests run on recorded output.

### Parity

No default changes, so weasel's partition, plan, record and map stay the same. Tests: every stage resolves for weasel's
frozen config (`examples/weasel.config.mjs`) to the harness, model, effort and budget it uses today; `agents` overrides
each; `requireAgents` refuses a `scan` harness other than `lmstudio` and an `edit` stage on a harness that cannot edit.

### Docs

README's config section gains `agents`, the stage table, and `gemini`; `src/agent/index.mjs`'s header documents stages
and kinds in place of roles.

## Left to the builder

- Whether `agent` and `saturate.matcher` print a deprecation line (no; they keep working silently — *my call* unless the
  builder sees a reason).
- Gemini's exact flags, stream format and tool names, read from the installed CLI.
- Where `JOB_ROLES` (`account.mjs`) and `ledger.mjs`'s harness-by-`does` lookup move to stages.
