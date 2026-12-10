# One fix model: Implementation Plan

> **Unbuilt (2026-12-10).** Nothing below is in the tree yet. Approved by Mike ("go", 2026-12-10); kouhai t-1114.
>
> **For agentic workers:** REQUIRED SUB-SKILL: use superpowers:subagent-driven-development or superpowers:executing-plans
> to carry this out task by task. Steps use checkbox (`- [ ]`) syntax.

**Goal:** every surface (the fix queue, history, area counts, the landing panel, `scour drive ls`) shows numbers and
stages that agree automatically, because each one displays one served model instead of deriving its own.

**Architecture:** a fix run becomes one id over one or more areas, with one record. The server computes each defect's
state once, in `src/`, and serves it. Every count is a tally of those states over a scope (an area, a run, the whole
queue). A run's stage is a field the landing writes to the record, not something read out of log text. Costs hang off
the same records: detection cost on delve passes, fix cost on runs, each split per area and per defect.

**Tech stack:** Node ESM `.mjs` with no build (`src/`), vitest, and the Vite/React dashboard (`dashboard/`).

**Spec:** the design messages in the session of 2026-12-10, summarized here:

| Mike's ask (2026-12-10) | Where this plan answers it |
|---|---|
| "rework fix ids so that one id can contain more than one area and each drive gets a single id … consistent throughout" | Tasks 1–2 |
| "job 723 says 8 open 5 fixed, history says 13/13, and the landing pane is confusing … agree automatically" | Tasks 3–6 |
| "a better job separately tracking cost to detect and fix defects" | Task 7 |

## Why surfaces disagree today (read in the code, 2026-12-10)

| Surface | Derived in | Rule today |
|---|---|---|
| Fix queue row, area counts, tiles | `dashboard/src/saturation/fixStatus.ts` `defectStatesOf` / `stateCountsOf`, in the browser | closed only once a landing, ruling or registry line closes it; an unlanded fix counts as open (`merging` is computed, but `stateCountsOf` adds it to `open`) |
| History row | `src/scourHistory.mjs` `fixEntryOf` | a `fixed` verdict counts as soon as it is written, landed or not; `defects` counts batches, not the run's areas |
| Landing panel | `src/scourLanding.mjs` `landingOfLog`, which parses `scour.log` text | whatever line it last recognized; folds a group by pid (`oneLandingPerProcess`) |
| `scour drive ls` | `src/scourGuideList.mjs` | per-area lease plus record |
| Group drives | `src/scourGuideGroup.mjs` `openGroup` | one `claimFixRunIn` per member, so a drive of k areas takes k ids, each with its own `record.json` holding `group: [{run, area}]` |

## Global constraints

- weasel's behavior stays at parity except where this plan changes it. Add one bullet to `CLAUDE.md`'s parity list naming
  the changed run record and served state, dated the day it lands.
- Records already on disk, committed in weasel (`.skulkr/scour/fix-<N>/record.json`) and in the state directory
  (`~/.local/state/<tenant>-skulkr/scour/fix-<N>/`), are **read and folded, never rewritten** (Mike's pick, 2026-12-10).
  An old group folds into its lowest run number, which is already the `N` in its branch `scour<N>-group-b1`.
- One pathway per decision: delete each replaced derivation in the same change that replaces it. No surface keeps a
  private copy of a rule.
- The landing path is live. Merge to skulkr `main` only while no weasel landing runs (`skulkr scour drive ls --tenant
  weasel` shows none `landing`), and build in a worktree.
- Two or more test files go to the fleet (`onto do --kind test …`, see `CLAUDE.md` "Commands"), after committing.

## Review focus

1. **An old group mid-flight when this lands.** A drive opened under the old shape (k records) and landed under the new
   code must land once, record once, and show as one run. Task 2 owns the test.
2. **An area in two runs.** An area whose old run landed and whose new run is open: its defect states take the newest
   run's verdicts, and its history shows both runs. Task 3 owns the test.
3. **A run that ends without landing** (halted, a failed verify, the fixer gone). It must leave every live surface at
   once and show its defects as `fixed` (unlanded), not open. Tasks 3 and 5.
4. **Carried and moved defects.** A defect carried from a donor keeps the donor run's verdict, as `fixStatusesFor` does
   today; one moved out is closed here. Task 3.
5. **A group's cost.** One guided session fixes several areas; its cost must be split among them, not counted once per
   member. Task 7.

---

### Task 1: The fix run record and its reader

**Files:**
- Create: `src/fixRun.mjs` (the record shape and `fixRunOf`)
- Create: `src/fixRun.test.ts`
- Modify: `src/scourFixStatus.mjs` (`fixRunsIn` returns `fixRunOf`'s shape)

**Interfaces:**
- Produces: `fixRunOf(dir: string, n: number): FixRun | null` and `fixRunsIn(cfg): FixRun[]` (one per run id, old groups folded), where
  `FixRun = { n, dir, guided, spot, started, finished, landedAt, landing, stage, branch, base, areas: FixRunArea[], jobs: string[] }`
  and `FixRunArea = { area, ledgerCommit, size, batches, landing }`.
  `stage` is one of `fixing | verifying | boarding | waiting | combining | preflight | gate | repairing | merging | landed | ended`.
- Produces: `runOfArea(runs: FixRun[], area: string): FixRun | undefined`, the newest run naming the area.

- [ ] **Step 1: Write the failing tests** in `src/fixRun.test.ts`:
  - `reads a one-area run as a run with one area`: a temp `fix-7/record.json` in today's shape (`area`, `batches`) gives `areas.length === 1` and `areas[0].area === 'a.b'`.
  - `folds an old group into its lowest run`: `fix-10`, `fix-11`, `fix-12`, each with `group: [{run:10,area:'x'},{run:11,area:'y'},{run:12,area:'z'}]`, give one run `n === 10` with `areas.map(a => a.area)` equal to `['x','y','z']`, and no runs 11 or 12.
  - `reads a new multi-area record as written`.
- [ ] **Step 2:** run `npx vitest run --maxWorkers=1 src/fixRun.test.ts`; expect FAIL (module missing).
- [ ] **Step 3: Implement `src/fixRun.mjs`** and point `fixRunsIn` at it. Callers that read `run.record.area` move to `run.areas` in Task 2.
- [ ] **Step 4:** the test passes.
- [ ] **Step 5:** commit: `read every fix run as one id over its areas, folding old groups`.

### Task 2: One id per drive, written in the new shape

**Files:**
- Modify: `src/scourGuideGroup.mjs` (`openGroup`: one `claimFixRunIn`, one record with `areas`; `membersOf`, `takeUpGroup`)
- Modify: `src/scourFix.mjs`, `src/scourGuide.mjs`, `src/scourGuideRun.mjs`, `src/scourLand.mjs`, `src/scourTakeover.mjs`,
  `src/scourGuideVerify.mjs`, `src/scourGuideList.mjs`, `src/registryFixes.mjs`, `src/fixBatchStats.mjs`, `src/lanes.mjs`,
  `src/delveLive.mjs`, `src/scourRenamePlan.mjs`, `src/scourTrain.mjs`, `src/scourVerifyPool.mjs` (every `record.area` / `fix-${n}` reader)
- Modify: `src/scourPaths.mjs` (`fixRecordDirOf` unchanged; one committed record per run)
- Test: `src/scourGuideGroup.test.ts` and each touched module's test file

**Interfaces:**
- Consumes: `fixRunsIn`, `runOfArea` (Task 1).
- Produces: every area of a drive leases `jobs: fix-<N>` with the same `N`; `scour drive <N>`, `scour halt <N>` and `--land` accept a run number as well as an area; `scour drive ls` prints one line per run.

- [ ] **Step 1: Failing tests:**
  - `opens a group as one run`: opening three areas claims exactly one new `fix-<N>` directory, and each area's lease names `fix-<N>`.
  - `lands a group once`: the landing writes one `.skulkr/scour/fix-<N>/record.json` whose `areas` names all three, plus each area's ledger record.
  - `lands an old-shape group under the new code`: Review focus 1.
  - `drive ls lists a run once`: three areas print one line with the run number and all three areas.
- [ ] **Step 2:** run them; they fail.
- [ ] **Step 3: Implement.** Branch names stay as they are (`scour<N>-group-b1`, `scour<N>-<area>-b1`).
- [ ] **Step 4:** run the touched tests on the fleet; all pass.
- [ ] **Step 5:** commit: `give each drive one fix run id over all its areas`.

### Task 3: Defect state on the server

**Files:**
- Create: `src/defectState.mjs`, `src/defectState.test.ts`
- Modify: `src/saturate.mjs` (`scour ls --json` serves `states` per ledger), `src/scourFixStatus.mjs` (`openTestFor` reads it)

**Interfaces:**
- Consumes: `fixRunsIn` (Task 1), the registry lines, rulings (`rulingsOn`), `ledger.defects` with `movedTo` / carried links.
- Produces: `defectStatesOf(ledger, runs, rulings): Map<string, DefectState>` with
  `DefectState = { state: 'open'|'fixing'|'fixed'|'landing'|'closed'|'question', reason: null|'landed'|'ruled fixed'|'dismissed'|'duplicate'|'filed'|'moved'|'registry', run: number|null, tile: string }`.
  `fixed` means a verified fix on a branch whose run has not landed and is not landing; `landing` means the same, with the run's `stage` past `fixing`.
- Produces: `tallyOf(states: Iterable<DefectState>): { open, fixing, fixed, landing, closed, question, closedBy: Record<reason, number> }`.

- [ ] **Step 1: Failing tests,** porting `dashboard/src/saturation/fixStatus.test.ts`'s cases to the server shape, plus:
  - `drive 723`: 13 defects, 8 with `fixed` verdicts on an unlanded run, 4 ruled fixed, 1 dismissed, tally `{ fixed: 8, closed: 5, open: 0, closedBy: { 'ruled fixed': 4, dismissed: 1 } }`; after the run lands, `{ closed: 13 }`.
  - Review focus 2, 3 and 4, each a test.
- [ ] **Step 2:** they fail.
- [ ] **Step 3: Implement.** Move `defectStateFor`'s rules from `fixStatus.ts` here; `fixStatusesFor` stays as the verdict reader it feeds.
- [ ] **Step 4:** they pass.
- [ ] **Step 5:** commit: `compute each defect's state once, on the server`.

### Task 4: Every count is a tally

**Files:**
- Modify: `src/scourHistory.mjs` (`fixEntryOf` takes its counts from `tallyOf` over the run's defects in every area)
- Modify: `src/scourFixQueue.mjs` (queue rows' `open` / `questions` from the tally)
- Modify: `src/scourGuideList.mjs` (`drive ls`'s "n of m fixed" from the tally)
- Create: `scripts/compare-tallies.mjs`, a one-off check run before Task 5 that prints, for every weasel area, the old page counts beside the new served tally, and every area where they differ for a reason other than unlanded fixes

**Interfaces:**
- Consumes: `defectStatesOf`, `tallyOf` (Task 3).
- Produces: history rows `{ run, areas: string[], tally, usd }`, no longer `area` or `fixed`; queue rows carrying `tally`.

- [ ] **Step 1: Failing tests:** `a run's history row and its areas' queue rows sum to the same tally`, for one run over two areas.
- [ ] **Step 2:** fails.
- [ ] **Step 3: Implement**; run `node scripts/compare-tallies.mjs` from `~/src/weasel` and fix every difference it lists.
- [ ] **Step 4:** tests pass, and the script lists no unexplained difference.
- [ ] **Step 5:** commit: `take every fix count from one tally of defect states`.

### Task 5: The run's stage, written by the landing

**Files:**
- Modify: `src/scourLand.mjs`, `src/gateRun.mjs`, `src/scourTrain.mjs`, `src/scourGuideVerify.mjs` (write `stage` to `fix-<N>/record.json` at each step, `landed` or `ended` at the end)
- Modify: `src/scourLanding.mjs` (`landingsIn` reads `stage` from the record; delete `STAGES`, `stageOf`, `oneLandingPerProcess`; keep the lane and repair parsing, which reads facts, not stage)
- Test: `src/scourLanding.test.ts`, `src/scourLand.test.ts`

**Interfaces:**
- Consumes: `FixRun.stage` (Task 1).
- Produces: `setRunStage(cfg, n: number, stage: FixRun['stage']): void` in `src/fixRun.mjs`, the only writer.

- [ ] **Step 1: Failing tests:** `a landing's stage follows its record`; `a run that landed or ended is not listed as landing` (Review focus 3).
- [ ] **Step 2:** fail.
- [ ] **Step 3: Implement.** A run whose process died without writing `landed` or `ended` reads as `ended` once its lease is dead.
- [ ] **Step 4:** pass.
- [ ] **Step 5:** commit: `record a fix run's stage where the landing is, not in its log text`.

### Task 6: The page displays the served model

**Files:**
- Modify: `dashboard/src/saturation/fixStatus.ts` (delete `defectStatesOf`, `defectStateFor`, `stateCountsOf`; keep the tile and type definitions)
- Modify: `dashboard/src/saturation/saturation.types.ts` (`states`, `tally`, run `areas`, `stage`)
- Modify: `FixList.tsx`, `DelveList.tsx`, `LedgerList.tsx`, `LedgerHero.tsx`, `LandingPanel.tsx`, `RunRow.tsx`, `guidedGroup.tsx`, `Cycles.tsx`, `FixShelf.tsx`, and the dev server's `summedListingOf`
- Test: those components' tests

**Interfaces:**
- Consumes: the served `states`, `tally`, run `areas` and `stage` (Tasks 3–5).
- Produces: one live row per run, wherever runs are listed. The fix queue gets a **Fixed (unlanded)** column in a softer color beside **Closed** (Mike's pick, 2026-12-10).

- [ ] **Step 1: Failing tests:** `FixList shows one row for a three-area run`; `the queue row, history row and hero agree for drive 723's fixture`.
- [ ] **Step 2:** fail.
- [ ] **Step 3: Implement.** `guidedGroup.tsx`'s grouping by pid goes; group a run's areas by `run`.
- [ ] **Step 4:** pass. Then open `http://localhost:5214/#weasel/scour` in the shared Chrome and check one live drive on every surface; `emilia restart dashboard` first if the page serves old code.
- [ ] **Step 5:** commit: `draw the Scour page from the served defect states and runs`.

### Task 7: Separate cost to detect from cost to fix

**Files:**
- Create: `src/defectCost.mjs`, `src/defectCost.test.ts`
- Modify: `src/guidedCost.mjs` (a guided session's cost split among the run's areas by the defects each closed, Review focus 5)
- Modify: `src/saturate.mjs` (serve `cost` per ledger and per run), and the dashboard's spend views

**Interfaces:**
- Consumes: `FixRun` (Task 1), `tallyOf` (Task 3), the ledger's per-pass `costUsd`, a run's batches' `costUsd`, `openBatchCostOf`.
- Produces: `costOf(ledger, runs): { detectUsd, fixUsd, perFound: number|null, perClosed: number|null }` per area, and
  `runCostOf(run): { usd, byArea: Record<area, number> }`. `perFound` is detection spend divided by defects found;
  `perClosed` is fix spend divided by defects the area's runs closed.

- [ ] **Step 1: Failing tests:** `splits a group's session cost by defects closed per area`; `an area's detect and fix spend sum to what its ledger and runs recorded`.
- [ ] **Step 2:** fail.
- [ ] **Step 3: Implement.** First check whether today's `fixSpend` counts a group session once per member (the likely double count); the test pins the split either way.
- [ ] **Step 4:** pass.
- [ ] **Step 5:** commit: `track detect and fix cost per area, run and defect`.

### Finally

- [ ] Add the parity bullet to `CLAUDE.md` and the run record shape to `docs/scour.md`; delete this plan once it is all built (`CLAUDE.md`: a finished plan is scaffolding).
- [ ] Settle kouhai t-1114.
