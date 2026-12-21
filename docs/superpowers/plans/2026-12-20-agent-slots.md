# One Agent Slot per Stage, and Gemini — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every model stage names its harness in one config map, `agents.<stage>`, with model, effort, cache lifetime and budget keyed by the same stage names; Gemini joins Claude and Codex as a harness.

**Architecture:** A stage table (`src/agent/stages.mjs`) gives each stage a kind (what tools it gets) and a fallback chain of keys, so an unset slot reads exactly what that stage reads today. `agentFor(cfg, stageOrRole)` resolves through it; harness adapters set flags by kind and settings by chain. Job shells and dispatch carry the stage, so stages that borrowed another's role today (repair, conflict, scan verify and prove, causes, categorize) get their own slot.

**Tech Stack:** Node ESM `.mjs`, no build; vitest; JSDoc types checked by `npm run typecheck`.

**Spec:** `docs/superpowers/specs/2026-12-20-agent-slots-design.md` (Task 5 corrects two rows of its table: there is no separate scan judge job, and scan verify and prove run on Claude today, not on `review`'s harness).

## Global Constraints

- weasel at parity (CLAUDE.md "Rules"): with no `agents` key, every job line, model, effort, budget and harness is the same as before this change, for `examples/weasel.config.mjs` and for `resolveConfig({})`.
- `src/config.mjs` holds every default; no other file holds a project-specific value.
- Never run a real round or delve against a project from here.
- One test file: `npx vitest run --maxWorkers=1 <file>`. Two or more: commit, then `onto do --kind test --task skulkr-agent-slots --about "<why>" --expect 3m -- npx vitest run --maxWorkers=2 <file> <file> …`. Whole suite: `onto test`. Typecheck: `npm run typecheck`.
- `vitest run -u <file>` puts `-u` last.
- Commit each task on `main` when its tests pass (Mike's standing rule), ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## The stage table (decided here; Task 1 builds it)

| Stage | Kind | Settings chain (models, effort, cacheTtl, budget) | Harness when `agents` names none along the chain |
|---|---|---|---|
| `review` | review | review | `agent` (string, or its `.review`) |
| `delve` | review | delve, review | the source (delves pass it; see Task 3) |
| `match` | answer | match | `agent` / `.match` |
| `fold` | answer | fold, ledgerMatch, match | `saturate.matcher`, else `claude` |
| `fix` | edit | fix | `agent` / `.fix` |
| `repair` | edit | repair, fix | as `fix` |
| `conflict` | edit | conflict, repair, fix | as `repair` |
| `scanVerify` | review | scanVerify, review | `claude` |
| `scanProve` | edit | scanProve, fix | `claude` |
| `causes` | answer | causes, fold, ledgerMatch, match | as `fold` |
| `categorize` | answer | categorize, match | as `match` |
| `scan` | scan | — | `lmstudio`, the only harness it takes |

"As X" means: `agents.<this>`, else X's whole resolution. The chain for harness lookup is the stage's own name, then the stages it says "as", so `agents.repair` unset and `agents.fix: 'codex'` runs repairs on Codex. `ledgerMatch` is a settings key only (today's `models.ledgerMatch`, `budget.ledgerMatch`), never a stage. Triage is added by its own plan.

## Review Focus

1. A config with `agent: 'codex'` and no `agents`: fold still resolves to `claude` (its `saturate.matcher` default), scan verify and prove to `claude`, and everything else to Codex, as today.
2. A delve over sources `['codex', 'claude']` with `agents.review: 'gemini'` set: each delve review runs on its source, not on `agents.review`.
3. A resumed night whose scan prove or conflict repair job came home: `cameHome` reads its result file with the harness that ran it (its stage's), not `fix`'s or `repair`'s.
4. `--matcher codex` on a command, with `agents.fold: 'claude'` in the config: the flag wins for that command.
5. `agents.fix: 'lmstudio'`, or `agents.scan: 'claude'`: `requireAgents` throws before anything is spent, naming the stage and the key.

---

### Task 1: The stage table and resolver

**Files:**
- Create: `src/agent/stages.mjs`, `src/agent/stages.test.ts`
- Modify: `src/agent/index.mjs` (resolver, `requireAgents`, header comment), `src/agent/index.test.ts`, `src/config.mjs` (add `agents: {}` with a doc comment beside `agent`)
- Delete: `src/agent/roles.mjs` (its importers move to `stages.mjs`: `codex.mjs`, `index.mjs`)

**Interfaces:**
- Produces:
  - `STAGES: string[]`: the twelve stages above, in table order.
  - `kindOf(stage: string): 'review' | 'answer' | 'edit' | 'read' | 'scan'`. (`read` is unused until the triage plan.)
  - `stageOf(role: string): string`: a dispatch role to its stage. `'review-verify'` → `scanVerify`; any other `review-*` → `review`; a stage name → itself; throws on anything else.
  - `settingOf(map: Record<string, any> | undefined, stage: string): any`: the first defined `map[key]` along the stage's settings chain, else `undefined`.
  - `harnessNameOf(cfg, stage: string): string`: the harness column above.
  - `agentFor(cfg, stageOrRole: string)` (in `index.mjs`, same name and export as today): `AGENTS[harnessNameOf(cfg, stageOf(stageOrRole))]`; throws `no agent named <name> for <stage> jobs (config \`agents.<stage>\`); known: claude, codex` on an unknown name.
  - `requireAgents(cfg)`: for every stage but `scan` and `delve` (delves go through `requireSources`), the agent and its `problemFor(cfg, stage)`; throws `<problem> (config \`agents.<stage>\`)`. For `scan`, throws `scan runs only on lmstudio (config \`agents.scan\`)` unless `harnessNameOf` is `lmstudio`.
  - `agentRoleOf` is gone. Its callers use `stageOf`, and harnesses use `settingOf` for models.

- [ ] **Step 1: Write the failing tests** in `src/agent/stages.test.ts`:
  - `settingOf walks the chain`: `settingOf({ fix: 'f' }, 'conflict')` is `'f'`; `settingOf({ ledgerMatch: 'opus', match: 'haiku' }, 'causes')` is `'opus'`; `settingOf({}, 'repair')` is `undefined`.
  - `stageOf maps dispatch roles`: `['review-A', 'review-codex', 'review-verify', 'repair', 'scanProve']` → `['review', 'review', 'scanVerify', 'repair', 'scanProve']`; `stageOf('verify')` throws.
  - `harness defaults reproduce today's` (cover every row of the table): with `resolveConfig({ agent: 'codex' })`, `review`, `match`, `fix`, `repair`, `conflict` and `categorize` give `codex`; `fold` and `causes` give `claude`; `scanVerify` and `scanProve` give `claude`; `scan` gives `lmstudio`. With `{ agent: 'codex', saturate: { matcher: 'codex' } }`, `fold` and `causes` give `codex`.
  - `agents overrides along the chain`: `{ agents: { fix: 'codex' } }` gives `codex` for `repair` and `conflict`; adding `agents: { conflict: 'claude' }` gives `claude` for `conflict` only.
- [ ] **Step 2: Extend `src/agent/index.test.ts`**: keep its two tests, changing `agentRoleOf` to `stageOf` and the expected messages to the new `agents.<stage>` form. Add: `requireAgents(resolveConfig({ agents: { fix: 'lmstudio' } }))` throws `no agent named lmstudio for fix jobs`; `{ agents: { scan: 'claude' } }` throws `scan runs only on lmstudio`.
- [ ] **Step 3: Run both files, one at a time**, and confirm they fail (`stages.mjs` not found).
- [ ] **Step 4: Implement `stages.mjs`**, and rewire `index.mjs` and `codex.mjs`'s import. `codex.mjs` keeps its behavior for now: replace `agentRoleOf(role)` with `stageOf(role)` mapped through `settingOf(cfg.codex.models, …)`.
- [ ] **Step 5: Run both files; then `npm run typecheck`.** Both should pass.
- [ ] **Step 6: Commit** `stages: one slot per stage, falling back to the keys each read before`.

### Task 2: Harnesses set flags by kind and settings by stage

**Files:**
- Modify: `src/agent/claude.mjs` (`roleFlags` → `kindFlags`, `line`), `src/agent/codex.mjs` (`problemFor`, `line`, `resultOf`)
- Test: `src/agent/claude.test.ts` (create if absent), `src/agent/codex.test.ts`

**Interfaces:**
- Consumes: `kindOf`, `settingOf`, `stageOf` from Task 1.
- Produces: `line(cfg, stageOrRole, opts)` and `resultOf(raw, { cfg, role })` take any stage or dispatch role. Flags come from `kindOf(stageOf(role))`; model, effort and `cacheTtl` come from `settingOf(c.models|c.effort|c.cacheTtl, stage)`. Codex's `problemFor(cfg, stage)` refuses the `scan` kind, and a stage whose `settingOf(codex.models, stage)` is unset (`codex needs \`codex.models.<stage>\``) or unpriced.

- [ ] **Step 1: Capture golden lines before changing anything.** Add a test, `job lines are unchanged for weasel's config`. For `examples/weasel.config.mjs` resolved, and for `resolveConfig({})` and `resolveConfig({ agent: 'codex' })`, it records `agentFor(cfg, r).line(cfg, r, { promptFile: 'p.md', budgetUsd: 5, progress: '' })` for `r` in `['review-A', 'match', 'fix', 'repair']` with `toMatchSnapshot()`. Run it once to write the snapshot (`npx vitest run --maxWorkers=1 src/agent/claude.test.ts -u`, `-u` last), and commit the snapshot alone first.
- [ ] **Step 2: Write the failing tests:**
  - Claude: `agents: { conflict: 'claude' }, claude: { models: { conflict: 'opus' } }` gives `--model opus` for `conflict` and not for `fix`. The `scanVerify` line carries `--allowedTools` and `CLAUDE_BASH_MAINTAIN_PROJECT_WORKING_DIR=1`, the review kind's.
  - Codex: `problemFor(cfg, 'repair')` is `''` with only `codex.models.fix` set (by the chain). The `conflict` line carries `--add-dir`, the edit kind's.
- [ ] **Step 3: Run each file; the new tests should fail and the snapshots should pass.**
- [ ] **Step 4: Implement.** Branch the flags on the kind (`review` → today's review flags; `answer` → today's match flags; `edit` → today's fix flags), not on the role string. The review-only env var keys off the review kind.
- [ ] **Step 5: Run both files; then typecheck.** The snapshots must not change.
- [ ] **Step 6: Commit** `harnesses: flags by a stage's kind, models and effort by its chain`.

### Task 3: Jobs carry their stage

**Files:**
- Modify:
  - `src/jobs.mjs` (shells take a stage)
  - `src/dispatch.mjs` (`COMMITTING`, `FIX_ROLES`, `cameHome` through `stageOf`)
  - `src/repair.mjs` (`repairJob` takes `role`)
  - `src/conflict.mjs` (passes `role: 'conflict'`)
  - `src/scanJudge.mjs` (verify runs `reviewShell` with stage `scanVerify`; prove dispatches as `scanProve`; `judgeConfigOf` stops rewriting `agent`)
  - `src/saturateJobs.mjs` (`sourceConfigOf` and `ledgerMatchConfigOf` write `agents`)
  - `src/saturate.mjs:293` (`--matcher` sets `agents.fold`)
  - `src/askModel.mjs` (takes a stage)
  - `src/defectCategories.mjs` (passes `categorize`)
  - `src/defectCauses.mjs` (passes `causes`, dropping its `ledgerMatchConfigOf` rewrite)
  - `src/ledger.mjs` and `src/account.mjs` (`JOB_ROLES` names stages: `delve` → `delve`, `fold` → `fold`, `fix` → `fix`)
- Test: `src/saturateJobs.test.ts` or `src/ledgerMatcher.test.ts` (whichever holds `sourceConfigOf`/`ledgerMatchConfigOf` tests), `src/dispatch.test.ts`, `src/askModel.test.ts` (create if absent)

**Interfaces:**
- Consumes: Task 1's `stageOf`, `settingOf`, `harnessNameOf`; Task 2's `line`.
- Produces:
  - `reviewShell(cfg, area, budgetUsd, prompt = 'review.md', stdin = false, stage = 'review')` and `matchShell(cfg, area, budgetUsd, prompt = 'match.md', stage = 'match')`.
  - `repairShell(cfg, area, budgetUsd, local = null, { verify = true, stage = 'repair' } = {})`. `proveShell` runs stage `scanProve`. `fixShell` runs `fix`.
  - `repairJob(ctx, area, { …, role = 'repair' })` dispatches as `role`, runs the shell with `stage: role`, and takes the budget `settingOf(ctx.budget, role)`.
  - `askModel(cfg, prompt, { budgetUsd = 1, stage = 'match' } = {})`.
  - `sourceConfigOf(cfg, source)` returns `{ ...cfg, agents: { ...cfg.agents, review: source, delve: source } }`.
  - `ledgerMatchConfigOf(cfg)` takes the name `cfg.agents?.fold ?? cfg.saturate?.matcher ?? 'claude'` and returns `agents: { ...cfg.agents, match: name, fold: name }` plus today's models rewrite.

- [ ] **Step 1: Write the failing tests:**
  - `a delve's source outranks agents.review`: `agentFor(sourceConfigOf(resolveConfig({ agents: { review: 'gemini' } }), 'codex'), 'review-codex').name` is `codex`.
  - `--matcher outranks agents.fold`: with `agents: { fold: 'claude' }` and the flag set to `codex`, the matcher command's config resolves `fold` to `codex`. Test through the function `saturate.mjs:293` uses, extracted if needed.
  - `cameHome reads a scan prove and a conflict repair with their own harness`: with `agents: { scanProve: 'codex', conflict: 'codex' }`, a job directory holding a `codex.jsonl` result, an `exit` and a `fix.mbox` counts as home for roles `scanProve` and `conflict`.
  - `askModel resolves its stage`: with `agents: { categorize: 'codex' }`, `askModel`'s agent is Codex for `categorize` and Claude for `match`. Inject the spawn, or assert on `agentFor` as `askModel` calls it.
- [ ] **Step 2: Run each test file; the new tests should fail.**
- [ ] **Step 3: Implement.**
  - `COMMITTING` gains `conflict` and `scanProve`; `FIX_ROLES` gains them too, so they take the fix pool.
  - `judgeConfigOf` no longer forces `claude` through `agent`. The `claude` default now comes from the table, so `agents.scanVerify` and `agents.scanProve` take effect.
- [ ] **Step 4: Run each file; then typecheck. Commit, then run the touched test files and Task 2's snapshot file together on the fleet** (the `onto do` form above). They should pass.
- [ ] **Step 5: Commit** `jobs carry their stage: repair, conflict, scan verify and prove, causes and categorize get their own slots`.

### Task 4: Gemini as a harness

**Files:**
- Create:
  - `src/agent/gemini.mjs`
  - `src/geminiProgress.mjs`, the stream filter, modeled on `src/codexProgress.mjs`
  - `src/agent/gemini.test.ts`
  - `src/agent/fixtures/gemini-*.jsonl`, recorded streams
- Modify: `src/agent/index.mjs` (`AGENTS` gains `gemini`), `src/config.mjs` (a `gemini` block)

**Interfaces:**
- Consumes: `kindOf`, `settingOf`, `stageOf`; the agent contract in `index.mjs`'s header.
- Produces: `gemini`, an agent object with:
  - `name: 'gemini'`, `instructions: 'GEMINI.md'`, `coAuthor: 'Gemini <noreply@google.com>'`, `resultFile: 'gemini.jsonl'`;
  - `progress`, `problemFor`, `line`, `resultOf`, `timeoutMin`, `reviewExpect`, `limitResetOf`, `meteredOf` (always `true`, since it is billed by the token), and `stdin: true`.
- Config: `gemini: { home: undefined, models: {}, effort: {}, prices: {}, timeoutMin: 45, reviewExpect: '8m' }`.
  - `models` and `prices` are empty, so naming `gemini` anywhere fails `requireAgents` with `gemini needs \`gemini.models.<stage>\``.
  - `prices[model]` is `{ input, cachedInput, output }` in dollars per million tokens, as Codex's are.

- [ ] **Step 1: Get the CLI's real output. Ask Mike first:** this fetches `@google/gemini-cli` from npm, and running it needs his Google sign-in.
  - With his OK, run `npx -y @google/gemini-cli --help` and save it to the scratchpad.
  - Read off the flags for prompt, model, `--output-format stream-json`, approval mode, allowed tools and sandbox.
  - Then record one stream per kind on a throwaway prompt in a scratch directory, never a project's code: a plain answer, a read-only tool use, a file edit, and a quota or error reply. Each goes into `src/agent/fixtures/`.
  - If Mike says no, stop this task after Step 2's tests are written against the documented format, and leave it unmerged.
- [ ] **Step 2: Write the failing tests in `gemini.test.ts`:**
  - `resultOf` on each fixture gives the reply text, the tokens (`input` net of cached, `cacheRead`, `output`) and `turns`. Its `costUsd` is priced from `gemini.prices`; with no price it is `0`.
  - `error` is true on the error fixture, and `limitResetOf` reads its reset time, or gives `null` when the reply names none.
  - Each kind's `line`:
    - review and read: read and search tools plus shell, and no edit tool;
    - answer: no tools;
    - edit: auto-approve in the job's tree;
    - every kind: `--model` from `settingOf(gemini.models, stage)`, the `perl -e 'alarm…'` wrapper from `gemini.timeoutMin`, the pipe through `geminiProgress.mjs`, and the exit status written to `exit`.
  - `problemFor` refuses the `scan` kind, a missing model, and a missing price.
  - `requireSources(cfg, ['gemini'])` passes once `gemini.models.review` and its price are set.
- [ ] **Step 3: Run the test file; it should fail.**
- [ ] **Step 4: Implement `gemini.mjs` and `geminiProgress.mjs`.**
  - The filter writes `skulkr: says:` lines for messages and `skulkr: reads|searches|uses` lines for tool calls, as `codexProgress.mjs` does. It writes the kept events to `resultFile`.
  - For the edit kind it reuses `progress.mjs`'s commit counting, as Codex's does.
- [ ] **Step 5: Run the test file; then typecheck.**
- [ ] **Step 6: Commit** `gemini: a third harness, priced from its token counts`.

### Task 5: Docs and the spec's corrections

**Files:**
- Modify: `README.md` (the config section gains `agents`, the stage table above, and `gemini`), `src/agent/index.mjs` header (stages and kinds in place of roles), `docs/superpowers/specs/2026-12-20-agent-slots-design.md`, `docs/HANDOFF.md`

- [ ] **Step 1: Update the spec's table.** Drop the `scanJudge` stage. Scan verify and prove fall back to `claude`. `causes` falls back to fold's harness, not match's.
- [ ] **Step 2: Write the README section** from the stage table in this plan. Include one example: `agents: { fix: 'codex', conflict: 'claude' }`.
- [ ] **Step 3: Update the handoff.** The agent-slots part is done; next is the triage plan, from `docs/superpowers/specs/2026-12-20-triage-stage-design.md`.
- [ ] **Step 4: Run the whole suite and typecheck.** `onto test` and `npm run typecheck` should both pass.
- [ ] **Step 5: Commit** `docs: agent slots and gemini`.
