# The Triage Stage — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A `triage` stage that rules on an area's questions and set-aside defects and reads its unread queued defects for shared causes, as one model job per area, with a queue, cut, drain and lanes of its own.

**Architecture:** `triage` joins the stage table as kind `read` (it opens code, writes nothing). `src/scourTriageWork.mjs` says what an area holds for triage and keeps the ask list and attempted marks; `src/scourTriageStage.mjs` runs the job (hold the ledger, check out `main` read-only, fill the brief, run the agent, validate and record the reply); `src/scourTriageQueue.mjs` is its queue and drain on `drainCut`. The page gets a Triage tab drawn as Split's is.

**Tech Stack:** Node ESM `.mjs`, no build; vitest; JSDoc types checked by `npm run typecheck`; the dashboard's React + TypeScript.

**Spec:** `docs/superpowers/specs/2026-12-20-triage-stage-design.md`. Departs from it in one name: the batching module becomes `src/scourFixPlan.mjs`, not `scourPlan.mjs`, since `src/scourPlans.mjs` (delve plans) already exists and the two would read as one.

## Global Constraints

- weasel at parity (CLAUDE.md "Rules"): with the triage drain never started and `agents.triage` unset, every job line, plan, record and map is as before; the rename changes no behavior.
- `src/config.mjs` holds every default: `budget.triage: 3`, `saturate.triageLanes: 1`.
- The stage's harness, unset, is `fix`'s (`as: 'fix'`), and its settings chain is `['triage', 'fix']`, so a Codex-run config with `codex.models.fix` passes `requireAgents` unchanged.
- Never run a real triage, delve or round against a project from here.
- One test file: `npx vitest run --maxWorkers=1 <file>`. Two or more: commit, then `onto do --kind test --task skulkr-triage --about "<why>" --expect 3m -- npx vitest run --maxWorkers=2 <file> <file> …`. Whole suite: `onto test`. Typecheck: `npm run typecheck`. Dashboard: `cd dashboard && npx vitest run <file>` and `npx tsc --noEmit -p .`.
- Commit each task on `main` when its tests pass, ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. A reply that rules an id twice, names an id it was not handed, or puts an awaiting id in `read`: nothing is recorded and the job fails, rather than half a reply landing.
2. A reply that leaves ids out: those get the `attempted` mark, so the queue does not take the area again for them alone; a later delve's new defect queues it again.
3. A ledger moved to `main` (a new `reviewAt`, same `commit`) keeps its read marks and attempted marks; a `--fresh` ledger (a new `commit`) is read again.
4. A triage job killed mid-run: its worktree is removed and its lease released (`finally`), and no rulings commit is half-written.
5. `fixed` naming a commit the repository does not hold: refused with the reply, nothing recorded.

---

### Task 1: The fix plan's module takes its name

**Files:**
- Rename: `src/scourTriage.mjs` → `src/scourFixPlan.mjs`, `src/scourTriage.test.ts` → `src/scourFixPlan.test.ts`
- Modify: every importer (`grep -rln "scourTriage.mjs" src`), `docs/scour.md` (the Stages row `triage` → `plan`, its mentions of the batching step), `README.md`'s mentions of `src/scourTriage.mjs`, CLAUDE.md's layout line if it names it

**Interfaces:**
- Produces: `src/scourFixPlan.mjs`, exports unchanged (`fixPlanFor`, `fixPlanLines`, `recurredIn`, `filesOf`, `fileOf`, `resolvedFile`, `BATCH_MAX`, `SIZE_LIMIT`).

- [ ] **Step 1:** `git mv` both files; rewrite the imports with `sed`.
- [ ] **Step 2:** Run `npx vitest run --maxWorkers=1 src/scourFixPlan.test.ts` and `npm run typecheck`. Both pass.
- [ ] **Step 3:** Commit `plan: the fix plan's batching step is plan, not triage`.

### Task 2: `triage` in the stage table, kind `read`

**Files:**
- Modify: `src/agent/stages.mjs`, `src/agent/claude.mjs` (`stageFlags`), `src/agent/codex.mjs` (`line`), `src/config.mjs` (`budget.triage: 3`), `src/agent/index.mjs` (`BRIEF_ROLE.triage = 'triage'`)
- Test: `src/agent/stages.test.ts`, `src/agent/claude.test.ts`, `src/agent/codex.test.ts`

**Interfaces:**
- Produces: `TABLE.triage = { kind: 'read', chain: ['triage', 'fix'], as: 'fix' }`. Claude's `read` flags: `--allowedTools` of `c.reviewTools` without its `Write(`/`Edit(` entries, the review kind's denials, tuned; and `CLAUDE_BASH_MAINTAIN_PROJECT_WORKING_DIR=1`. Codex's `read` line: `--sandbox read-only` in place of `workspace-write`.

- [ ] **Step 1: Write the failing tests:**
  - `stages.test.ts`: `kindOf('triage')` is `'read'`; `harnessNameOf(resolveConfig({ agent: 'codex' }), 'triage')` is `'codex'`; `{ agents: { fix: 'codex', triage: 'claude' } }` gives `'claude'`; `settingOf({ fix: 'f' }, 'triage')` is `'f'`.
  - `claude.test.ts`, `the triage line reads and writes nothing`: the line for `triage` holds `--allowedTools`, `Read`, `Bash(git log:*)`, and no `Write(` or `--dangerously-skip-permissions`.
  - `codex.test.ts`: the `triage` line holds `--sandbox read-only` and no `--add-dir`; `problemFor(cfg, 'triage')` is `''` with only `codex.models.fix` set.
  - The existing weasel snapshot tests stay unchanged.
- [ ] **Step 2:** Run the three files one at a time; the new tests fail.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run the three files and `npm run typecheck`; all pass, snapshots unchanged.
- [ ] **Step 5:** Commit `stages: triage, a read stage, on fix's harness until given its own`.

### Task 3: What an area holds for triage

**Files:**
- Create: `src/scourTriageWork.mjs`, `src/scourTriageWork.test.ts`
- Modify: `src/scourRulings.mjs` (`ruleDefects` split into `ruleGroups`, which `ruleDefects` calls)
- Test: `src/scourRulings.test.ts`

**Interfaces:**
- Consumes: `heldIn`'s logic (`scourRulings.mjs`), `unreadSymptomsIn` (`scourSymptoms.mjs`), `fixShelfOf` as `saturate.mjs`'s `rule` uses it.
- Produces:
  - `awaitingIn(cfg, root, ledger): string[]`: ids `heldIn` would list (a `question` verdict, or design-sized on the shelf's `ask` with no ruling). Refactor `heldIn` to build on an exported `heldIdsIn(ledger, shelf): { id, why }[]`.
  - `triageStateOf(cfg): Record<string, { ask: { ids: string[], why: string, date: string }[], attempted: string[] }>` from `<state>/scour/triage-ask.json`, keyed `<area>@<ledger commit>`; `settleTriage(cfg, ledger, { ask, attempted })` appends to its key.
  - `settledIdsOf(cfg, ledger): Set<string>`: its ask ids and attempted ids.
  - `triageWorkOf(cfg, root, area): { ledger, awaiting: Defect[], unread: Defect[] } | null`: each list without settled ids; null where the area has no ledger or both lists are empty.
  - `ruleGroups(cfg, root, ledger, groups: { ids, ruling, why, in? }[], say, message?): Ruling[]`: validates every group as `ruleDefects` does, appends every ruling, makes one commit of `rulings.jsonl` (message default `rule on scour <area> <ids…>`).
- [ ] **Step 1: Write the failing tests** (use the fixtures `scourSymptoms.test.ts` and `scourRulings.test.ts` build):
  - `triageWorkOf lists awaiting and unread, less what is settled`: a ledger with a `question` verdict on D1, D2 and D3 open and unread, D3 marked read → awaiting `[D1]`, unread `[D2]`; after `settleTriage(cfg, ledger, { attempted: ['D2'], ask: [] })` → unread `[]`, and with D1 on the ask list → `null`.
  - `marks survive a move`: the same ledger with a new `reviewAt` and the same `commit` keeps them; a new `commit` loses them.
  - `ruleGroups commits once`: two groups (`fix` on D1 D2, `dismiss` on D3) → three lines in `rulings.jsonl`, `git log --oneline` one commit more; a group with an unknown id throws before anything is written.
- [ ] **Step 2:** Run both files; they fail.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run both files, then `src/scourSymptoms.test.ts` (`heldIn`'s output unchanged), then typecheck.
- [ ] **Step 5:** Commit `triage: what an area holds for it, and rulings in one commit`.

### Task 4: The triage job

**Files:**
- Create: `src/scourTriageStage.mjs`, `src/scourTriageStage.test.ts`, `briefs/triage.md`
- Modify: `src/askModel.mjs` (`runStage`), `src/scourHistory.mjs` (`recordedDelvesOf` keeps only `kind` `delve` or none), `src/saturate.mjs` (`scour triage <area>` dispatch, usage line)

**Interfaces:**
- Consumes: Task 2's stage, Task 3's `triageWorkOf`, `settleTriage`, `ruleGroups`; `markSymptomsRead`, `symptomLines`; `withLedgerHeld`; `appendHistory`; `settleRuledSpots`, `dropSpentFromFixQueue`, `queueRuledToFix` (as `scour rule` calls them).
- Produces:
  - `runStage(cfg, stage, prompt, { cwd, budgetUsd }): { reply, record, costUsd }` in `askModel.mjs`: what `askModel` does, in `cwd` (it makes `<cwd>/.skulkr/out` and copies `agent.progress.copies()` in first), `askModel` now calling it with a scratch dir.
  - `parseTriageReply(reply, { awaiting: string[], unread: string[], hasCommit: (sha) => boolean }): { rulings, ask, read, left: string[] }`: throws `triage reply: <why>` on no JSON object, an id not handed in, an id twice, a ruling not in `fix|dismiss|fixed` (`filed` refused: "filing is a person's"), a `fixed` with no `in` or an unknown commit, an awaiting id in `read`, an empty `why`.
  - `triageArea(cfg, root, area, say, { run = runStage } = {}): { rulings: number, read: number, ask: number, left: number, usd: number } | null`.
  - `briefs/triage.md` placeholders: `{{area}}`, `{{files}}`, `{{awaiting}}`, `{{unread}}`, `{{instructions}}`.

- [ ] **Step 1: Write the failing tests** in `scourTriageStage.test.ts`:
  - `parseTriageReply`: one test per refusal above, each asserting the message; a good reply with D1 left out gives `left: ['D1']`; prose around the JSON parses.
  - `triageArea records a reply` (git fixture repo, `run` stubbed to answer a fixed JSON reply with `record.costUsd: 0.42`): `rulings.jsonl` gains the rulings in one commit; `symptoms-read.json` holds the `read` ids; `triage-ask.json` holds the ask entry and the left-out ids as attempted; `history.jsonl` ends with `{ kind: 'triage', area, rulings, read, ask, usd: 0.42 }`; the worktree is gone (`git worktree list` has one line).
  - `triageArea with nothing to triage`: answers null, `run` never called.
  - `a bad reply records nothing`: the stub answers a duplicate id; `triageArea` throws, `rulings.jsonl` is unchanged, no worktree is left, the lease is free (`holderOf` null).
  - `the prompt carries both lists`: the stub captures its prompt; it holds the awaiting defect's claim and fixer reason and the unread one's `cause:` line.
- [ ] **Step 2:** Run it; it fails.
- [ ] **Step 3: Implement `triageArea`**, in this order: `triageWorkOf` (null → say `<area>: nothing to triage`, return null); `withLedgerHeld(cfg, area, { about: { does: 'triage' } }, …)`; `git worktree add --detach <tmpdir>/skulkr-triage-<area>-<pid> <cfg.git.main>`; the prompt; `run(cfg, 'triage', prompt, { cwd: tree, budgetUsd: cfg.budget.triage })`; `parseTriageReply` with `hasCommit` from `git cat-file -e <sha>^{commit}` in `root`; record (`ruleGroups` with message `triage <area>: …`, `markSymptomsRead`, `settleTriage`); the spot and queue updates `scour rule` makes; `appendHistory`; a usage line `{ stage: 'triage', area, at, ...record }` on `<state>/scour/usage.jsonl`; the closing line `triage <area>: N rulings (F fix, D dismiss, X fixed) over M defects, K read, J to ask`. The worktree goes in a `finally` (`git worktree remove --force`). Each defect in the prompt's unread list comes with its open siblings' ids (the area's whole unread list is already in the prompt), so nothing more is handed.
- [ ] **Step 4: Write the brief** from the skill's "Rule on scour questions" steps 1–2 and "Read the queue for symptoms" steps 1–4 as instructions (spec "The brief"), ending with the reply's JSON shape exactly as the spec gives it, and: "`read` holds only ids from the unread list; leave out any id you did not get to."
- [ ] **Step 5: Wire `scour triage <area>`** in `saturate.mjs` (a bare area word after `triage` that is not a queue verb), and add it to `SATURATE_USAGE`.
- [ ] **Step 6:** Run the test file, `src/scourHistory.test.ts`, and typecheck; all pass.
- [ ] **Step 7:** Commit `triage: one job per area rules its questions and reads its queue for causes`.

### Task 5: The triage queue, its cut, drain and lanes

**Files:**
- Create: `src/scourTriageQueue.mjs`, `src/scourTriageQueue.test.ts`
- Modify: `src/scourCut.mjs` and `src/scourQueueWords.mjs` (`QUEUE_KINDS` gain `triage`; `handlerFor` for it), `src/scourAbove.mjs` (`dueIn` for triage), `src/lanes.mjs` (`triage` count, default `cfg.saturate.triageLanes ?? 1`), `src/lanesCommand.mjs` (`--triage N`), `src/config.mjs` (`saturate.triageLanes: 1`), `src/saturate.mjs` (dispatch, `--lanes`/`--triage` flags), `src/scourSymptoms.mjs` and the bare `rule` branch (closing pointer), `src/scourFixQueue.mjs` (`untriaged` per queued row)
- Test: `src/scourQueueWords.test.ts`, `src/lanes.test.ts`, `src/jams.test.ts`

**Interfaces:**
- Produces:
  - `triageQueueIn(cfg, root): { area, awaiting: number, unread: number, held: string | null, run?: true }[]`: every area not `off` with a ledger whose `triageWorkOf` is non-null; those on the fix queue first in its order, then the rest by priority (`tierFor`, `byLevel`), then id; above-cut first (`withRunFirst` on `cutOf(cfg, 'triage')`).
  - `triageQueueLines(rows): string[]` (as `splitQueueLines`, columns `awaiting`, `unread`, `held by`).
  - `drainTriageCut(cfg, { root, say, lanes = () => lanesOf(cfg).triage, pollMs })`: `drainCut(cfg, 'triage', …)` with `live: () => liveScoursIn(cfg, 'triage')`, `pick`: first above-cut area with `holderOf` null, `start`: off the cut, `spawnScour(cfg, root, ['triage', area], logOf(area))`, `logOf`: `<state>/scour/triage-<area>.log`, `putBack` to the cut's head.
  - `scourTriageCommand(cfg, root, words, args, say)`: `run [areas…]` (validates each is on the queue; `writeCut`; `startDrainOf(cfg, root, 'triage', ['triage', 'drain'])`), `run` with none clears, `ls`, `drain [--lanes N]` (sets the lane first), else `<area>` → `triageArea`.
  - `queueArgvOf` leaves `triage run|ls|drain` to that command (the handler's words are `['triage', verb]`); `triage add|drop` throws `the triage queue holds every area with something to triage: \`scour triage run <area>…\` sets those above its cut`.
  - A fix queue row's `untriaged`: its area's awaiting plus unread count after settling (0 for a live row).
- [ ] **Step 1: Write the failing tests:**
  - `scourTriageQueue.test.ts`: `queue order` (two areas on the fix queue in order B, A and a third C off it at priority 1 → `[B, A, C]`; an `off` area absent; an area whose ids are all attempted absent); `the drain picks an unheld area` (stub `holderOf` via a held lease fixture, or inject `holds`); `run refuses an area not on the queue`.
  - `scourQueueWords.test.ts`: `['triage', 'run', 'a']` → `['triage', 'run', 'a']` reaches the triage command; `['run', 'triage']` likewise; `['triage', 'add', 'a']` throws.
  - `lanes.test.ts`: `lanesOf` gives `triage: 1` by default; `setLanes(cfg, { triage: 2 })` then `lanesOf(cfg).triage` is 2.
  - `jams.test.ts`: a triage cut with an area above it and no drain is `stalled` with `queue: 'triage'`.
- [ ] **Step 2:** Run each file; the new tests fail.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run each file and typecheck; all pass.
- [ ] **Step 5:** Commit `triage: its queue, cut, drain and lanes`.

### Task 6: The page's Triage tab and History

**Files:**
- Create: `dashboard/src/saturation/TriageList.tsx`
- Modify: `src/saturate.mjs` (`ls --json` serves `triageQueue: triageQueueIn(cfg, root)`, `triageDrain: liveDrainOf(cfg, 'triage')`, and each recorded `triage` history line), `src/scourHistory.mjs` (`scourHistoryIn` includes triage lines as rows `{ kind: 'triage', area, ended, rulings, read, ask, usd }`), `dashboard/src/saturation/saturation.types.ts` (`QueueKind` gains `'triage'`; `TriageQueueRow`; the history row's `kind` gains `'triage'`), `useSaturation.ts`, `SaturationPage.tsx`, `ScourQueue.tsx` (mode Triage, shown while a row waits or the drain runs), the History list's row text, `dashboard/server/plugin.ts` (`queue=triage` → `scour triage run <ids…>`, `tenantArgs` `'triage-cut'`)
- Test: `dashboard/src/saturation/ScourQueue.test.tsx` (or the file holding `modesFor`), `dashboard/server/plugin.test.ts`, `dashboard/src/saturation/HistoryList.test.tsx`

**Interfaces:**
- Consumes: Task 5's rows, Task 4's history line.
- Produces: `TriageQueueRow { area, awaiting, unread, held: string | null, run?: boolean }`; `modesFor(splitting, triaging)`.
- [ ] **Step 1: Write the failing tests:** `modesFor(false, true)` holds Triage and not Split; `tenantArgs(list, name, 'triage-cut', ['a'])` ends `['scour', 'triage', 'run', 'a']` as `split-cut` does; a POST with `queue=triage` is accepted; a History `triage` row reads `triage · 3 rulings, 5 read, 1 to ask · $0.42`.
- [ ] **Step 2:** Run each; they fail.
- [ ] **Step 3:** Implement `TriageList` after `SplitList` (columns Area, Awaiting, Unread; held shown as Split shows it) and the rest.
- [ ] **Step 4:** Run each and `npx tsc --noEmit -p dashboard`; all pass. Then check the page itself at the running dashboard (http://localhost:5214) with playwright: the Scour page renders, and with no triage rows the Triage tab is absent.
- [ ] **Step 5:** Commit `page: the Triage tab and triage in History`.

### Task 7: Docs, skill, parity

**Files:**
- Modify: `docs/scour.md` (Stages: a `triage` row in place of `ask`, the old triage row now `plan`; "The flow"; "Rulings" and "Symptoms" around the stage), `README.md` (command list, Agents table row), `skills/skulkr-rule/SKILL.md` (points at `scour triage ls` and the stage), `CLAUDE.md` (layout line for the three new modules; parity entry: "the triage stage (docs/scour.md "Triage", 2026-12-20): a queue, drain and job of its own, never started unasked; with its drain not started, nothing changes; the batching step's module renamed `scourFixPlan.mjs`"), `docs/HANDOFF.md` (cut the triage part of its section), `docs/TODO.md` (the deferred items: triage gives `filed`; the page's ask list)
- [ ] **Step 1:** Write them.
- [ ] **Step 2:** Commit `docs: the triage stage`.
- [ ] **Step 3:** Whole suite on the fleet (`onto test`), and typecheck. Fix what fails.
