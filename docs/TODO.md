# TODO

Open work on skulkr. Each entry says when it closes.

- [ ] (P1) Did weasel's landing backlog shrink? (2026-12-22) Three changes went in that evening: a repair checks only what
  failed and what it changed (README "A repair's verify"), the postbuild builds its four apps at once, and fix lanes went
  from 2 to 3 (`skulkr scour lanes --fix-runs`, from about 22:50 UTC). The 18 hours before took 197 core-hours of fix
  verifies (repairs at least 37 of them, 54 jobs), 95 of gates; gate median 7.6 min, postbuild 5.4, its app builds 105 s
  (73 s on the one run timed after); landing start to `main` a median 14 min. At 18:12 that evening this machine had no idle
  CPU, a load of 379 and 91 MB free, so the third lane may cost more here than it lands: put it back to 2 if landings are no
  faster. Mike's second trunk, `next`, that unlanded fixes build on, is worth it if more than about 1 branch in 10 needs a
  conflict repair (4 in the three days before). Closes when a day's numbers are compared and the lanes and `next` decided.
- [ ] (P2) `src/scourWaker.test.ts`'s "ends a long sleep once a watched file changes" fails on teitou every time (twice in the whole
  suite and 3 of 3 alone, 2026-12-22: the watched write is not seen within 2 s), and passes on msb-uai, in the suite and alone, and on this machine, so it is
  that node, not load. If `fs.watch` reports nothing or late there, a drain still wakes at its `pollMs`. Closes when the cause is
  known and the test passes on teitou.
- [ ] (P3) Reset all can miss a model just typed (review, 2026-12-22): type a model in the prefs' Agents tab, open another
  prefs section, then press Reset all, all within 800 ms, and the model is sent after the reset: the timer outlives the tab,
  whose effect would have dropped it (`dashboard/src/audits/useAgentsTable.ts`). Closes when the waiting edits live where
  `resetMachineAgents` can drop them.
- [ ] (P3) The Questions page's two lags (final review, 2026-12-21): after rulings made out of list order before the
  listing rebuilds, `nextAfter` (`dashboard/src/questions/questionsModel.ts`) resumes after the last ruled row in list
  order rather than the rows just ruled; and the header's "N waiting on you" counts rows ruled but not yet dropped.
  Closes when the next question follows the rows just ruled and the count leaves the hidden ones out.
- [ ] (P2) Triage never handed a registry question (2026-12-21): the Questions page lists a defect whose registry line says
  `question` (`src/scourQuestions.mjs`), but triage's work is `heldIdsIn` (`src/scourTriageWork.mjs`), which reads only fix
  runs and the plan's ask list, so such a defect waits on a person even where triage could rule it (weasel's
  devtools.toolkit D14, 2026-12-21). Closes when triage's work takes the same list, or Mike says registry questions are a
  person's.
- [ ] (P2) A triage job's answers are lost when git's index is locked (2026-12-22, weasel `forge.story`): its rulings' `git add`
  met another process's `.git/index.lock`, so the job recorded nothing and its reply's cost was spent for nothing. Batch
  merges already retry a lock. `font.outline.parser` failed at its `git commit` the same evening, cause unread. Closes
  when the rulings commit (`src/scourTriageStage.mjs`) waits out a lock, with a test.
- [ ] (P2) The triage stage's open ends (docs/scour.md "Triage", 2026-12-20): its asks are answered on the dashboard's Questions page (2026-12-21); triage may not rule `filed`, since filing writes the project's to-do list; and nothing starts its drain on its
  own, so the pipeline still waits on a person between delve and fix (Mike: "let's not worry about that just yet").
  Closes when each is built or Mike drops it.
- [ ] (P1) Compile the patterns that show up in the defects found, and use them to tailor what reviewers look for, at the
  start of a project's pipeline or during it (Mike, 2026-12-18: "we want to start compiling a list of patterns that show
  up and start using them to tailor a list of things to look for, either at the beginning of a pipeline for a project or
  during it"). The list is
  `docs/defect-patterns.md` (2026-12-19): eight mistakes in how we build things, with the 32 causes that show them, their counts, and what was changed. Left: example
  defect ids in it, whether each came back, and its use. Mike, 2026-12-19: the findings are "worth pulling into an
  earlier stage in the development lifecycle at some point, maybe even as part of the skulkr pipeline"; and some are "really pointed
  feedback on weak points in our dev methodology. e.g. building things that allow state to get out of sync. that's just
  bad fundamentals". So the list is also for whoever designs and writes the code, not only reviewers.
  `skulkr causes` (2026-12-19) finds
  new ones; docs/HANDOFF.md has its first run. Design first: telling reviewers what to look for makes them find the same things, which skews the overlap the
  estimates rest on. Closes when a project's reviewers get a list made from its own and other projects' patterns, with
  a measure of whether they find more per dollar for it.
- [ ] `skulkr causes` says how many defects a cause made, not how lately (2026-12-19). On windease all but 24 of 5,031 were
  found on code from before the structural fixes, so `--file` would file causes the code no longer has. Show the date of
  the newest code each cause was found on, and have `--file` leave out one not found since a date given. Closes when
  `--file --dry` on windease lists only causes found in code that holds its 2026-12-18 fixes.

### Landings and drags (2026-12-15)

- [ ] weasel's `DragGhost` (or `ItemList`'s `GhostRows`) should draw rows in the dragged list's own row metrics
  (`--wzl-control-h`, font size, line height), not the theme root's: skulkr's queues set them by hand on any
  `[inert]:has(.scope)` (`ScourQueue.module.css`, 17ed80a). Closes when weasel ships it and that rule goes.
- [ ] Conflict repairs in windease's combined landing (fix 174, 2026-12-15 05:19) failed verify on 132 of 180 and 120 of
  172 test files, though they committed nothing: a broken tree or runner rather than a bad resolution? Read
  `fix-174/jobs/` repair-conflict logs. Closes on a diagnosis, fixed or filed.
- [ ] A gate failure no branch is blamed for (an e2e test: `e2e/workspace.spec.ts:318`, run 173's focus change) sends a
  train's riders to land one at a time, a gate each. Bisect the riders instead (half the batch, then half again)?
  Closes on a decision with Mike.

### One pathway per decision (audit, 2026-12-14)

Mike: "audit the project in general for things that we do in more than one way instead of being pushed through the
same code path". Three read-only reviewers reported these; each is a reading of the code, not yet checked by a run, so
confirm both sites before fixing. Each closes when one definition serves every site named.

- [ ] (P2) vitest `FAIL` lines parsed twice: `gate.mjs` `failedTestsIn` (needs `.test`/`.spec` and ` > `) and
  `verify.mjs` `failedTestsIn` (also scripts and whole files); weasel's `scripts/ci-checks.gate.ts` failures miss the
  gate's list. And test counts: `progress.mjs` `testTally` (first `Tests` line) vs `verify.mjs` `summaryCountsOf`.
- [ ] (P2) `fleet-fail:` lines: `gate.mjs` `whereOf` vs `preflight.mjs` `testsToRerun` and ~77; and `capstone.mjs` ~28,
  ~36 hardcode weasel's `^fleet-fail:` rather than `cfg.gate.failPrefix` (a project value outside `config.mjs`).
- [ ] (P2) The dashboard's delve-queue place, three ways: `subareaMap.ts` `queuePlacesOf` (counts planned areas),
  `queueCut.ts` `queuePlacesOf` (cut first, skips planned), `UnscouredArea.tsx` `delveQueueText`; with 2 planned, the
  Delve list's #3 is the map's #5. Serve each area's place from `scour ls --json`.
- [ ] (P2) Open, and each state's word and color: Fix (`FixList.tsx` ~32) and `TallyMarks` subtract questions from Open,
  the Delve list, hero, header and map don't; the unlanded state has five words (the hero's is a second "fixing");
  "checking" is "verifying" only in `RunRow`; a question is teal, pink, or `--wzl-warning` by place. One table by state.
- [ ] (P2) A fix run's landing phase read from its log text (`RunRow.tsx` `fixPhaseOf`) though the record has `stage`,
  which `markLandings` sets only on a landing's leader, never a rider. Serve `stage` for every run.
- [ ] (P3) Set aside: `l.id === l.area` inline at 12 dashboard sites, `ledger.tally === null` in `LedgerHero`, and
  `isSetAsideOf`'s copy of the server's name regex. Serve a `setAside` flag.
- [ ] (P3) Scour's command words: the dispatch in `saturate.mjs`, `RESERVED` (`scourNames.mjs`, lacks `pause`, `why`,
  `local`, `experiment`), `NOT_JOBS` (`scourExperiment.mjs`), and `QUEUE_KINDS` in both `scourCut.mjs` and
  `scourQueueWords.mjs`. One table of words.
- [ ] (P3) `fix-<N>` lease names: the regex at seven sites, each folding a guided group its own way. One
  `fixRunNumberIn` and an exported `runOfLease`.
- [ ] (P3) Closing verdicts: `CLOSED_UNFIXED` (`saturation.mjs`), `SETTLED_UNFIXED` (`scourSpot.mjs`), `ENTRY_REASON`
  (`defectState.mjs`, adds `moved`), `CLOSING_VERDICTS` (`defectCost.mjs`). One set in `fixVerdicts.mjs`.
- [ ] (P3) A run landed: `stageOf` (`fixRun.mjs`), `scourSpot.mjs` ~159, `fixSpend.mjs` (also wants `finished`),
  `cycledIn`. One: `run.stage === 'landed'`.
- [ ] (P3) Copies: filling a ledger's `lines` at six sites (`scourPrice.mjs` ~87 passes no root); `lock` and
  `halt.json` paths spelled out at ~10 and 3 sites; the findings-section parser in `progress.mjs` and `findings.mjs`;
  the round task prefix in `night.mjs` ~224 vs `names.jobOf`, and weasel's sweep naming its task by hand; `areasHeld`
  recomputed in `plan.mjs` and `resume.mjs`; `merge-base --is-ancestor` wrapped five times; night-log lines written
  as template strings and parsed by hand in `nightLog.mjs`; dashboard plural helpers (three), duration formats on one
  stat row, and fix-bump eligibility for one area vs a group.

- [ ] (P2) A fix branch whose area retired before it landed is stranded (2026-12-14, windease). Carry retires an
  area whose files a split took (`nuts.trees` → `nuts.trees.7c8dbd0498`), moving its open defects to the receivers,
  but `scour fix <area> --land` and `drive --land` then answer "has no scour ledger", so fix runs 17 and 22's
  branches (21 and 19 defects fixed) could only land by hand, and the receivers' copies stayed open until ruled
  `fixed`. Closes when landing a retired area's branch works and closes the receivers' moved copies of its fixed
  defects.
- [ ] (P3) The dashboard's README and a `main.tsx` comment still describe the 2.0.0 pin (2026-12-13, found reading
  6909233 for weasel's guide, Chapter 58). The README's "weasel" section says the page is pinned to 2.0.0 and calls
  the round lens, `anchorRect`, `LiveQuantity`, `outline.mask`, `hang`, and `rarityTones`/`toneAt` unreleased, needing
  the alpo link; the comment above `warmPrograms` says it is absent from 2.0.0. The manifest pins 2.1.0, which
  carries all of them. Closes when both describe the 2.1.0 pin.
- [ ] (P3) The Cycles table's highlighted rows restate weasel's `.highlightWeight` (`Cycles.module.css`, 2026-12-11):
  CSS `composes` resolves through `node_modules`, the published `@weasel-js/theme`, not alpo's linked checkout, and
  the module is unreleased (weasel `ec7e787c44`). Weasel versions lockstep, so it ships with weasel's next release
  (Mike, 2026-12-11). Closes when the dashboard's pin takes that release and `.live`, `.picked` compose it.

- [ ] (P3) `dashboard/src/saturation/served.drive723.test.tsx` fails at `main` (seen 2026-12-11, `ac50230` onward): its
  history row no longer renders the text `5 closed, 8 fixed of 13`, so `HistoryList`'s wording moved without the test.
  Closes when the test and the row agree.

- [ ] (P2) Fix spend on an area with no ledger left in the state directory (retired, renamed or split away) is in no
  ledger's `cost.fixUsd`, so the header's fixing total leaves it out: weasel's runs recorded $1,908.62, its ledgers
  show $1,679.74 (2026-12-10, read from `fixRunsIn` against `costOf`). Closes when such spend is counted on the ledger
  now holding the area's files, or shown apart.

- [ ] (P2) A fix run's record names no model, so cost per model can't be read off it (2026-12-07, Mike: "do we have a
  handle on how much fixes cost with each model we've used?"). `claude -p` fixers' `jobs/*/fix/claude.json` carry
  `modelUsage` (all Opus 5.5 so far: 280 jobs, $487, $0.34 per defect fixed, 2026-11-27..12-04); a guided batch's
  `costUsd` comes from `guidedCostOf` (`src/guidedCost.mjs`), whose transcript read already has `models` but drops
  them, and it is null for 150 of 205 guided runs (all before 2026-12-07). Closes when each batch records its models
  and `scour ls` or the dashboard sums cost per defect fixed by model.

- [ ] (P2) A commit on weasel `main` outside any fix run whose trailer is a bare `Defect: D27` closes nothing: with no
  area the registry can't place it, so the defect stays open and the next fixer finds it already fixed. Guided fix 687
  (2026-12-10) found ten such in labkit (7b13e869cd, b184735be1, 0879e02f7c among them) and they were ruled `fixed` by
  hand. Closes when the registry places a bare trailer by the area holding the commit's changed files, or a commit hook
  refuses one.

- [ ] (P2) A guided group's area is still a plain area to `scour fix` (2026-12-07, found building groups,
  `src/scourGuideGroup.mjs`): after a failed group landing a new `scour fix <area>` stacks on the group branch, carrying
  the other areas' fixes into its own. (`scour fix <area> --land` refuses since 2026-12-10, pointing at
  `scour drive <N> --land`.) Closes when `scour fix` on a group's area refuses or acts on the whole group.
- [ ] (P2) A guided open that fails partway leaves a run nothing can drop (2026-12-20, weasel runs 769 and 770, each
  failing to read a fixer brief its config's path missed, after the record was written): the group's
  `record.json` (guided, empty batches), worktree, branch and its lead area's lock were written, but no `guided.json` in
  the job dir, so `openGuidedRunOf` returns null; `scour halt` then falls to `haltCommand` ("fix run has one batch"),
  `drive ls` shows it `fixing … none of 0`, and the area stays held. Dropped by hand (record marked dropped, worktree
  removed, lock moved). Closes when an open writes its record last, or halt drops a guided record with no guide file.

- [ ] (P3) An eject from a guided group's landing is credited to its lead area only (2026-12-07,
  `src/scourGuideGroup.mjs`). Closes when the eject names the member whose defect the ejected commit carries.

- [ ] (P3) `src/scourLand.test.ts` "leaves main and the branch alone when the gate is red" failed once locally and
  passed three runs after and on the fleet (2026-12-07). Closes when the cause is found and fixed.

- [ ] (P2) `scour ingest` of a cut area's report stops at the first part another scour holds, leaving the parts before
  it ingested and those after it not, with no way to redo only the rest: rerunning the parent ingests the early parts
  twice. Seen 2026-12-06 with `routing.interactions.dispatcher` while guided run 313 held `.gestures`; `.matching` was
  ingested by hand from `splitReportOf`'s output. Closes when ingest checks every part's hold before staging any, or
  stages the free parts and names a command that ingests only the held ones later.

- [ ] (P2) Collapse the partition's cut and scour's subareas into one way of cutting areas (Mike, 2026-12-07: "we
  should probably collapse those two concepts"). Today the partition (`partition.maxFiles`, `maxLines`, `chunkBy`,
  `tolerance`) is recomputed at every command's start, with no pin, so a fix that pushes a directory past a cap recuts
  it and strands its ledgers until `scour carry` runs; subareas (`saturate.subareas`, `src/scourAreas.mjs`) cut on top of
  it by line target and arm, pinned in `cuts.json`. Two size rules, two id schemes (`.hub` and `_N`), two ways a
  ledger moves. Rounds read only the partition, and weasel's rounds must keep their partition until its cutover.
  blits runs `partition.tolerance` 1.25 since 2026-12-07 (Mike; its 20 delved parts merged into 10 areas by `scour
  carry`). Closes when one cut, pinned once made, serves rounds and scour.

- [ ] (P2) `src/jobs.test.ts` fails on `main` ("write the on-fleet script before a local fixer starts…"): it expects
  `task="proj-$name-` in the on-fleet script, which since 6636733 and 352c96a (2026-12-06) builds `task="$base-$name-…"`
  from the local job's task (`src/verify.mjs`, `onFleetScript`). Seen in `onto test` at f9b588f (2026-12-07). Closes
  when the test pins the new name and passes.
- [ ] (P2) Run `skulkr scour carry --closed --tenant blits` again once `core.mix.debug.tap` is free: the rerun of
  2026-12-07 ~12:30 carried weasel's five held receivers and the rest of blits', and skipped that one, held by a
  running scour. Closes when a run for each tenant moves nothing and skips nothing.
- [ ] (P1) The dashboard's vite dev server stops seeing file edits: after an edit, `/src/...` keeps serving the old
  module until a restart (`emilia restart skulkr/dashboard`), while `?t=<now>` serves the new one (seen 2026-12-08,
  twice, on `FixList`/`queueCut` and `LedgerList`). An open page then fails on a missing export. Suspect the alpo
  plugin's watch over `~/src/weasel`. Closes when an edit reaches a reloaded page without a restart.
- [ ] (P2) The dashboard's `npm run typecheck` fails on `main` with 13 errors across `areaData.ts`, `Treemap.tsx`,
  `Cycles.tsx`, `DelveChart.tsx`, `LedgerDetail.tsx`, `LedgerHero.tsx`, and three test files (seen 2026-12-06 at
  7ad40fe), some from commits 35 hours old, so nothing runs it on the dashboard's commits. Closes when it passes and a
  check that commits already run covers the dashboard.

- [ ] (P3) A capstone failure in weasel's `scripts/core-inventory.test.ts` is laid at no branch: core re-exports other
  packages, so a branch that adds an export (fix 306's `PathBreak`, in geom) changes neither the test's imports nor
  `packages/core/exports.inventory.json`, which its message names (2026-12-06; the guided brief now has fixers run
  `inventory:core -- --update`). Fixing it means blaming by the export names the diff lists (`+ @weasel-js/core
  PathBreak (type)`) and the branch that declares them, which `gate.blame` cannot do from the log alone. Closes when
  such a failure is laid at its branch.
- [ ] (P3) `src/scourLand.test.ts` "leaves main and the branch alone when the gate is red, and with --ready" failed once
  in a full `onto test` (5.5 s, 2026-12-06) and passed alone on the fleet right after: a timing-sensitive test. Closes
  when what it waits on is found and it passes under a loaded node.
- [ ] (P3) `dashboard/src/saturation/SaturationPage.test.tsx` "draws the map above the defects" fails on an unexpected
  `"priority"` entry (seen 2026-12-06 by the queue-columns change, which did not touch it). Closes when it passes.
- [ ] (P3) `dashboard/src/saturation/SaturationPage.test.tsx` "lists every area on the map and every ledger as a tree"
  reads the Ledgers tree's top rows as `core4`, `geom1`, `ui2`, not `core`, `geom`, `ui` (run alone in a copy beside
  this machine's `dashboard/node_modules`, 2026-12-10; fails the same at 67099d0). Closes when it passes.
- [ ] (P3) `dashboard/src/saturation/SaturationPage.test.tsx` "lists scour's queue in its own pane…" and "switches the
  queue to the fix queue…" each fail on a two-row deep equal (seen 2026-12-13 at e55a256's successors, with and without
  the uncommitted edits then in the tree). Closes when both pass.
- [ ] (P3) The landing speedups of 2026-12-06 are barely measured on real landings: a guided `--land` verifying before
  it boards and skipping the preflight, the first capstone cycle's repairs beside `main`'s check, and a red landing
  lending the merge lock while its repairs run (`lendMergeLock` in `src/runs.mjs`). Baseline from
  `~/.local/state/weasel-skulkr/scour/landings.jsonl` on 2026-12-05: `landMin` median 7.6 clean, 10–35 red. Read
  2026-12-06 01:00: one red landing since (stroke_4, 26.3 min), which lent the lock to fix 229 for 8 minutes. Closes
  when a few more red landings' `landMin` and the lock wait (`waitedMin.lock`) of landings queued behind them are read
  against that.
- [ ] (P2) Codex re-sees its own findings far more than another reviewer does, so Chao2 may read a Codex-only area as
  nearer saturation than it is (measured 2026-12-06 over weasel's ledgers; prices went per source the same day, README
  "Pricing by source"). Of the defects Codex found first, its next three Codex passes re-saw 81.6% (2,125), but the
  next three Claude passes only 27.0% (137); Claude's own finds were re-seen 41.9% by the next three Claude passes
  (1,306). Codex's share of singletons is no higher overall (43.9% against Claude's 44.7%), but in ledgers both ran
  it is 54.3% against 44.1%, mostly finds Claude never re-sees. `scripts/minPassesProbe.mjs` shows the effect on stopping (2026-12-06, 189 Codex delves over two days): where the next-new gate trips before `saturate.minPasses`, it predicts 13% new and the next pass finds 17-22%, about 2-3 new defects a pass at $0.10-0.14 each, under the $0.25 limit; the floor is what keeps those delves going. Closes when Codex-only areas' unseen estimates are
  checked against a Claude delve run on the same areas afterward, or the correlation is modeled.
- [ ] (P3) Weasel's verify pool (`saturate.verifyPool: { hold: 600, lanes: 2 }`, built 2026-11-30) has never been seen
  working: no log under `~/.local/state/weasel-skulkr/scour/` holds a `verify pool:` line, and no `verify-pool/`
  directory exists (checked 2026-12-06). Closes when a pooled verify shows in a fix run's log, or the pool is turned off
  as unused now that weasel fixes through guided runs.
- [ ] (P3) On the Scour page, a ledger's header (hero, stop gates, cycles, passes chart) is taller than the room the
  map leaves it in a window around 1100 px tall, so the defects list and the Files panel beside it get 0 px and show
  nothing until the map's seam is dragged up (seen 2026-12-05, `animator.engine_1`: detail 307 px, all of it header).
  Closes when the defects and files keep a minimum height, the header scrolling or folding instead.

- [ ] (P2) Eject probes gave readings their trees cannot explain (weasel landing 202, 2026-12-04): with the first 16 of
  24 commits, `typecheck` passed though those commits held `dragAction.test.ts:196`'s TS4104 cast, and with 17 it
  failed, so the eject reverted quantity's `5d245d0455`, which touches no plot file. Suspect the probe tree's checks
  (incremental `tsbuildinfo`, or `--changed` scoping against the probe's base) rather than the code. Read
  `eject-probe-*.preflight.log` in `~/.local/state/weasel-skulkr/scour/fix-202/`. Again in 207's landing: the first 5
  of 11 commits passed typecheck on teitou (`eject-probe-2`) and failed with 211's `stopWriting` error on msb-uai
  (`eject-probe-5`). Separately, a probe's verdict is by failing step, not error, so a probe failing typecheck for
  another reason matches (210 blamed D1 that way). Git blame now runs first (docs/scour.md "Ejecting"), but bisection
  still trusts these readings. Closes when a probe's verdict is shown to match a clean check of its tree, or the cause
  is fixed, and probes compare errors rather than step names.
- [ ] (P2) Run skulkr on Codex alone (Mike, 2026-12-04: "i want skulkr to be as agnostic as possible so i can
  configure it to run with codex instead"). Codex runs review, match and fix jobs (`src/agent/codex.mjs`); usage-limit
  waits, the metered watch and the card's badge (`GPT`) go through each job's agent; `scour next` and `scour drive`
  refuse outside a Claude Code session, and local mode refuses Codex (2026-12-04). The ledger matcher runs on
  the agents table's `fold` row or `--matcher` (2026-12-04; the table's since 2026-12-21), though no Codex matcher has folded a real pass yet. Open: a Codex fixer has no checks proof, so its hand-back verifies every
  check; no fleet node has Codex installed, so a Codex fixer runs only under `--local-fix`; and the first real Codex
  fix run (weasel fix 205, `apps.chart.src.part1_2`, 2026-12-04) has not been read back. Closes when a night and a scour
  fix run work with `agent: 'codex'`, each gap moved behind the agent interface or refused for Codex up front.
- [ ] (P2) The fix queue offers an area whose files are gone: weasel's `apps.draw.src.part2_4` (apps.draw.src.svg) led
  it on 2026-12-05 though `929d8c21ed` (2026-12-02) deleted all five of its files, moving the code into `packages/svg`;
  its ledger, at `c1f6644a67`, cited only deleted paths, and guided fix 214 had to re-find each defect in the kit.
  214 left two (D6, D8) without a commit and its record read them `not fixed`, leaving them open for the next fixer;
  both turned out already handled in `@weasel-js/svg` and were ruled `fixed` at `929d8c21ed` by hand.
  Closes when the queue, and `scour drive`/`scour fix`, flag an area whose ledger's files no longer exist at `main`,
  and say where the defects' code went or ask for rulings, and a run's skipped defect citing a deleted file is asked
  about rather than recorded `not fixed`.
- [ ] (P2) A capstone repair can undo a defect's fix and the record still says fixed: weasel landing 213 (2026-12-05)
  dropped `warnNoFallbackOnce` and its test, added by the fixer for D8 ("under 'substitute' with no usable fallback
  family, a font miss is silent"), to stop a double warning, while the record kept `[D8] fixed 1ee5447f97`. Closes when
  a landing compares each fixed defect's trailer commit against the repairs' diffs (a repair removing lines that commit
  added) and either reopens the defect or asks for a ruling.
- [ ] (P2) A landing that waited for the merge lock says nothing when it takes it (`waitForLease` in `src/land.mjs`,
  and the train's wait): weasel's fix 210 held the lock and ran its preflight for minutes while its log's last line
  still read `batch: waiting for the merge lock, held by scour fix 207 … (pid 22357)`, a holder long gone (2026-12-04).
  Closes when taking the lock after a wait logs a line, and the map reads it.
- [ ] (P3) `src/land.mjs` is past 300 lines (313 after the eject step's gateless retest, 2026-12-04; 334 with repairs beside `main`'s check, 2026-12-06): the capstone cycle and the eject
  cycle each want their own module beside `batchAndTest`. Closes when it is split along them.
- [ ] (P3) A spot fix round's size counts every blocking defect in the fix queue, so areas the round skips on purpose
  (stroke.outline, defects waiting on a ruling) hold it below its cap: round 16 read 11/12 with nothing left to fix
  (`withBatchSizes` in `src/handFixes.mjs`). Closes when the size leaves out what the round cannot take.
- [ ] (P3) Taking a red guided run back up (`scour drive core.core.ops` after 163's red preflight, 2026-12-03) threw
  once from `addGuideTree`'s `setup.worktree` (weasel's `node scripts/link-workspaces.mjs`) and worked on the next
  call; the error went to stderr and was lost. The worktree had been removed by `--land` and was being re-added.
  Closes when the failure is reproduced and fixed, or `addGuideTree` puts the setup's stderr in the throw so the next
  one says why.
- [ ] (P2) A resumed session cannot take its own guided run back while its old Claude Code process lives:
  `holdFor` (`src/scourGuideRun.mjs`) matches the lease by pid, and the resumed session has a new pid and session id.
  On 2026-12-04, runs 209 and 210 were held by the exited session's process, still alive because its landings were its
  children, and the lease was rewritten by hand. Closes when `scour drive` can take a hold from a process with no live
  fixer working the run (a `--take`-like flag, or a check that the holder is idle), refused while one is.
- [ ] (P3) `scourLand.test.ts`'s "leaves main and the branch alone when the gate is red" times out at 5 s (5.2–5.9 s
  measured 2026-12-02, at `HEAD` too, under load from two fleet landings and an agent's test runs). Closes when it
  passes in an idle run, or its timeout is raised with a reason.
- [ ] (P3) `scourWaker.test.ts`'s "ends a long sleep once a watched file changes" fails in full runs on teitou: both of
  2026-12-17 and 12-18 read `slept` 2 s after the write, where studio and msb-uai pass and teitou passes it alone, five
  times of five. Not known: whether `createWaker`'s (`src/scourCut.mjs`) file event comes late there or never. Closes
  when a full run on teitou passes, with the longer wait it needs or a fix for a lost event.
- [ ] (P2) The dashboard's suite fails on a fleet tree whose `dashboard/node_modules` is stale (`TypeError: pref.ramp is
  not a function`, 2026-12-07). onto's node plugin reinstalls only when the root lockfile changes, so on 2026-12-17
  `skulkr-wt1` on msb-uai and studio still had `@weasel-js/*` 2.0.0 against a lockfile pinning 2.1.0. After `npm
  --prefix dashboard ci` in each, all 505 tests pass there; other trees and nodes were not checked. Closes when onto
  reinstalls on a changed nested lockfile ("A node's setup drifts" in `~/src/onto/docs/TODO.md`).

- [ ] (P1) A drain runs on the dashboard's Claude account, always (Mike, 2026-12-02: "we should always put the drain
  and the dashboard on the same account"). Today a drain keeps whatever `CLAUDE_CONFIG_DIR` the process that started it
  had (`startDrainOf` in `src/scourCut.mjs`), so restarting the dashboard on another account left the fix drain on
  `~/.claude-pw`, and replacing it took a hand kill. Plan: the drain file records the drain's `configDir`; when the
  service starts or reads a drain on another account, it asks that drain to exit once idle (no fix run or delve live)
  and starts its own, and the Scour page's drain dot says which account a drain runs under until then. Closes when a
  dashboard restarted on another account brings its drains over without a hand kill.
- [ ] (P2) A delve after a fix run lands still reads the pre-fix code (2026-12-02, read from code, not run): only a
  spot fix moves a ledger's `reviewAt` (`scourSpot.mjs`), and `withFrozen` freezes `reviewCommitOf(ledger)`, so passes
  after a whole-area fix run's landing re-review code that still holds the defects it fixed. Chao2 stays honest there
  (`movedAfterOf` windows only real moves), but those passes spend on known defects. Closes when a landing moves
  `reviewAt` too, or this is ruled intended.
- [ ] (P1) A hero stat with a color band draws it across only part of the stat (Mike, 2026-11-30): the figure sits
  in two columns (its hung `$`/`%` apart from the digits, `StatRow` in `dashboard/src/saturation/LedgerHero.tsx`), and
  the band's tone covers only the area before the figure. Closes when the band spans the whole stat, label and figure,
  seen in the browser.
- [ ] (P2) A real job and progress manager in the dashboard (Mike, 2026-12-01): today a drain, a fix run or a delve is
  stopped by killing its pid by hand, its fleet verifies run on after it, and what holds a lane shows only in
  `fix-drain.log`. Wanted: every live job (drains, fix runs, delves, their model jobs and fleet tasks) listed with its
  progress, and stop/restart from the page. Closes when a run can be seen and stopped from the dashboard alone.
- [ ] (P2) Find what cut a saturation listing at exactly 2,097,152 bytes (2026-11-30): the page said `Unterminated
  string in JSON at position 2096534` beside a failed build. The server now keeps a listing only when it parses and
  writes its cache by rename, so a cut one is never served (tested). Ruled out by probe: the server's 32 MiB `maxBuffer`,
  the CLI's exit (`exitAfterFlush`), a build killed at its timeout (all 2.1 MB arrived), and a cache write killed
  mid-way (it leaves 0 bytes or the whole file). A read torn by a concurrent write does tear the file, but at arbitrary
  sizes. Closes when the 2 MiB source is named, or the poll's smaller size makes the question moot.
- [ ] (P2) A Homebrew upgrade of node blanks the dashboard until it restarts (2026-12-01): the server runs the CLI as
  `process.execPath` (`dashboard/server/plugin.ts`), the Cellar path of the node it started under, and once brew
  replaced simdjson 37 with 38 that binary died in dyld, so every `/api` call 500'd and the Scour page sat on "Reading
  the saturation ledgers…". Closes when the server survives a node upgrade (reruns under `node` from PATH when its
  own binary fails to start, or restarts itself) or says why on the page.
- [ ] (P2) A spot fix takes one defect when several are over `saturate.stopSeen` (2026-11-30): `spotDefectOf`
  (`saturation.mjs`) answers only the most-seen, so the resumed delve trips again with no pass between and each defect
  pays its own fix, landing and gate. ui.components.NumberField had five at its 11th pass (D4 7, D5 6, D1/D3/D6 5) and
  ran five spot fixes back to back (fix runs 89, 101, 108, 112, 115) over about three hours. Closes when one spot fix takes every
  defect at or over the limit, and settling records each.
- [ ] (P2) A train leader closes when the merge lock looks free, not when it holds it (2026-12-16): `gatherRiders` polls
  `waitForLockAndCombining`, closes, and `batchAndTest` then waits for the lock again, closed, behind anyone who took it
  between (a lone lander, a round). windease's `core.split-snapshot` sat closed 22 min that way at 04:06. `a0feccb` made
  lone landers rarer; closes when the leader takes the merge lock while still boarding and hands it to `batchAndTest`.
  Not as the fleet gate used to be handed (dropped 2026-12-23): the lock is held through the build by design, but no
  waiter for the gate may wait behind a holder that has not yet built.
- [ ] (P3) The ledger hero and live readout draw their own `StatRow` (`dashboard/src/saturation/LedgerHero.tsx`), a copy
  of the one weasel's `ui` extracted from it (2026-11-27); a fix to one, like dropping the 4ch floor (2026-11-29), has
  to be made twice. Closes when the Scour page renders weasel's `StatRow`, its hung `$`/`%` and tones moved there.
- [ ] (P2) A round's fixed finding records a sha that is not in the project (2026-11-29): round 89's `fix.md` names
  its fixer's commits (`cd67467986`, `b28dd89ba0`, `8108cae06d` for `routing.interactions.actions`), which the
  batch's landing rewrote, so the registry's `resolved.sha` for those defects resolves to no object in weasel. Closes
  when a landed round's resolved sha names the commit on `main` that carries the fix.
- [ ] (P2) An area icon still darkens where its glyph's shapes overlap in two cases `e1582fa`'s solid stencil misses
  (read from `dashboard/src/audits/auditPainter.ts`, not seen on screen): a fill that is not a plain color falls back
  to faded ink, and a raised cell's lid is drawn inside the `RAISED_ALPHA` group, whose alpha applies to each shape
  it draws. Closes when both draw the glyph once at an even tone.
- [ ] (P1) Design a topbar control for remote jobs (asked 2026-11-28): see what is running (delves, fix runs, the
  fix-queue drain, waiters), and pause, drain (finish what is running, start nothing new) or stop each, from the
  dashboard instead of `kill` by pid. Today `scour run` has no stop-after-this-area hook, so draining it meant a
  watcher script. Build it as a component other apps that run jobs can reuse (weasel's labs, onto), with skulkr as
  its first adapter. Closes when the design is written and skulkr's topbar uses it.
- [ ] (P1) onto refuses a job when the controller is loaded: the client's `git rev-parse --show-toplevel` runs with a
  3-second timeout (onto `client.go` `localRepoAt` through `caps.go` `execRun`), and any error comes out as "<dir> is
  not inside a git repository". On 2026-11-26, at a load average of 400–570, that refused Timeline fix run 3's batch 4
  verify. Until 92dfdc1 the wrapper then ran the verify on the controller, adding to the load; now it asks three times
  and fails. weasel-cd is fixing onto. Closes when onto's client calls git with no probe timeout and reports git's real
  error.

- [ ] (P1) A scour fixer killed at its 45-minute limit (`perl -e 'alarm 2700'`) is recorded as if it finished: an
  empty `claude.json`, so "no verdicts read" and `$0.00`, with its commits verified and branched as usual (2026-11-27,
  Timeline batch 4 at 44.9 min and registry batch 1 at 44.9 min, both under a loaded controller). Their verdicts and
  costs were filled in by hand from the branches' commits and the transcripts. Closes when a fixer that hits the limit
  is reported as timed out, its cost is read from its transcript, and its verdicts are read from its commits or
  marked unread with that reason.

- [ ] (P1) Check the new "Be complete" section of `briefs/scourTriage.md` (2026-11-28) on real delves: findings per
  pass on 4k+ areas, files read, and whether fixers' `not a defect` share rises. Ledgers that mix passes from before
  and after the change are inconsistent for Chao2; prefer fresh delves. Closes when the numbers are in docs/scour.md.
- [ ] (P2) Account for fixes in the unseen estimate: a fixed defect can't be re-sighted, so it stays a singleton and
  inflates Chao2's Q1 (the estimate runs high; `scale` predicted ≈16 unseen, its post-fix delve found 5). Candidate:
  a removal model with known exposure (each defect at risk until its fix landed), heterogeneous detection, fit by
  conditional likelihood. Backtest first on pre-fix ledgers that got a fresh delve (`scale`, `select`, `parallax`,
  `ui.components.Field`, `headless`, `rig`), no model spend. Also unmodeled: fixes that add defects, and fixers
  removing unseen ones in passing. Closes when the backtest is done and the estimator kept or dropped.
  The delve, fix, delve cycle is removal sampling (fisheries' depletion method; software's reliability growth models),
  and every landed fix run is a test of Chao2: the delve after it measures what the one before called unseen.
  `scripts/removalPairs.mjs` pairs them. Only `scale` is a true pair so far: it predicted 16.2 unseen (9.6
  bias-corrected), and its fresh delve after the fix found at most 5. A ledger stays at its commit, so `paint-kinds`'
  11 passes after its fix landed still read the pre-fix code: a test with nothing removed, where 5 passes predicted
  32.4 unseen (14.4) and 11 more found 4 new (2026-11-29). Both run high. The next tranche is the entry below.
- [ ] (P3) A fix run landed by hand stays `merging` on the dashboard forever, since only `record.landing` says a run
  landed (`fixLandingsOf`). Runs 1–12 and 15 had to be backfilled from git on 2026-11-30. Either derive a landing from
  `main`'s `scour<N>-` merges, or give hand landings a command that records them.
- [ ] (P2) Read out (2026-11-30): the removal test's 8 cycled areas, delved fresh after their fixes ($37.85, 5.7 kloc).
  The fresh ledgers held 59 defects. A model judge, reading each one beside its 4 likeliest pre-fix defects, called 7 the
  same as an old one: 6 the fix marked fixed but left open on another path, and 1 ruled not a defect. That leaves 52
  new. `git blame` puts 17 of those on lines the fix run wrote, which leaves 35 that Chao2 should have counted. Before
  the fixes, Chao2 had put 53.3 unseen across the 8 (bias-corrected, 40.2). The fresh delves' own estimates leave about
  13 more, so roughly 48 in all. That is between the two estimates, and no 2× bias shows. Per area the estimate tells
  nothing: `ui.components.Field` was rated 1.2 and had 9 new defects off the fix's own lines; `apps.chart.src.pipeline`
  was rated 6.0 and had 1. Eight areas cannot tell classic from bias-corrected Chao2; that needs about 15. Open: extend
  the test, or close it as "no gross bias". The judge's verdicts were scratch and are gone; rerunning the judge
  reproduces them.
- [ ] (P3) Decide where a recut goes, if anywhere. A part's cut is pinned once it has a ledger (Mike, 2026-11-29: no
  recutting during fixes; "if anything that belongs later in the pipeline"), so a pinned area keeps its parts even if
  its arm's target changes or its parts drift far from it. One candidate: recut between delve cycles, once every
  part's fixes have landed and before its next `--fresh` delve, setting the old part ledgers aside. Nothing does now.
- [ ] (P2) Read out (2026-11-30): the 2,600 arm's second round, its 15 parts delved fresh after their fixes ($119.23,
  31.1 kloc, $3.83 per kloc). The same judge called 8 of 118 the same as an old defect and 110 new: 3.53 per kloc, or
  2.76 per kloc leaving out the 24 on lines the fix run wrote. The bar was 2.8 per kloc for under $2.85 per kloc, so
  two cheap rounds do not match one at 1,000 lines: yield sits at the bar and cost is over it. The new defects bunch up:
  `apps.draw.src.dev_2` had 28, `core.canvas.part1_1` 27, and `core.canvas.SceneCanvas.part2_1` 15. After the first
  round, Chao2 had rated those three 5.1, 6.2, and 1.4. `core.canvas.part1_1` ran to the 40-pass cap ($28.62) still
  estimating 53.7 unseen. Open: pick the default target (TODO "Run the subarea size experiment to its close"), and
  find what makes those three parts so much denser than their first round showed.
- [ ] (P2) Consider a rotating set of round "seeds": each pass gets one of several focus prompts (error paths,
  lifecycle and cleanup, concurrency, numeric edges, API contracts…) so passes spread attention instead of re-finding
  the most salient defects. Passes would no longer be identical, which Chao2 assumes; consider stratifying the
  estimate by seed, or treating seeds as sampling occasions with their own detection rates. Closes when decided,
  and built if kept.
- [ ] (P1) Run the subarea size experiment to its close (docs/scour.md "Subareas", "The experiment"): `skulkr scour
  arms` reads it; it closes when the arms' defects-per-dollar curves separate or each holds about 15 areas delved to
  the stop rule, and the best arm becomes the default target.
- [ ] (P2) Rulings waiting on Mike (`skulkr scour rule <area>` lists each): `rig` D7 and D8, `cursor`'s design-sized
  defect, and the 24 other design-sized defects across ledgers; and three rulings in weasel `81d32d7217`
  (premultiplied gradient stops, straight WebGPU uploads, unsettable PlotDataPanel fields) that match no waiting
  defect (nearest: pdf D2). Closes when each is ruled or dropped.
- [ ] (P3) Ask Mike whether the legend may drop out for the "Stop gates" chart below ~2,050 px (`GateChart.tsx`).
  Closes on his answer.
- [ ] (P2) Build scour's **ask** stage (docs/scour.md "Stages", the `ask` row): a fix run's `question` verdicts and
  design-sized defects go to an agent that rules each one fix it (back to triage) or not a defect (closed); what needs
  a person leaves the pipeline, logged, and the Scour page lists it under "needs you". Rulings by hand exist
  (`skulkr scour rule`, docs/scour.md "Rulings", the `skulkr-rule` skill); the agent would write the same records.
  Held at Mike's ask (2026-11-28): written up, not to be built yet. Closes when a fix run's questions reach a ruling
  with no one asking for one.

- [ ] (P1) The dashboard serves `~/src/weasel/packages/*/dist`, and nothing rebuilds those builds when weasel's `main`
  moves, so the dashboard shows weasel as of its last hand build. On 2026-12-08 every dist dated from 2026-12-03 09:02,
  so weasel-ui's wider accent seam on hover (94ab53185b, that evening) never showed. Rebuilding one package isn't
  enough: the new `ui` imports `subscribePortalHosts`, which the stale `gestures` lacks, and the page goes blank. The
  fix that day was to rebuild every package on the fleet and copy the builds into place. Closes when a weasel landing,
  or alpo's link, keeps the linked dists current, or when the dashboard serves weasel's source.

- [ ] (P2) The dashboard runs on unreleased weasel (`dashboard/README.md`): `Tooltip`'s `anchorRect` (41906fd420, only on
  weasel's `batch/2026-11-27-scour`) and `LiveQuantity` (2e6a59c4be, on weasel `main`). Until a weasel release carries
  both: the hover cards draw at the window's top-left whenever the linked `~/src/weasel` dist lacks 41906fd420; the
  fleet's dashboard suite fails six files on missing exports; and the fleet's dashboard typecheck checks against
  published weasel, not the linked one. Closes when a weasel release has both and the dashboard pins it.

- [ ] (P2) On the Scour page in a window 900px tall with two live runs, the ledger's defects table gets no height at
  all: the live runs, the map and the ledger's header fill the right column, which does not scroll, so a picked
  defect's row is marked and scrolled to inside a pane nobody can see (2026-11-27, measured with Playwright at
  1440×900; at 1440×1500 the pane is 350px and picks show). Closes when the defects table keeps a usable minimum
  height, or the column scrolls, at 900px with two live runs.

- [ ] (P1) The dashboard's Scour page keeps a tab at 150–180% CPU while nobody touches it, whenever an area is live
  (2026-11-26; profiled 2026-12-07 over CDP on the dev server). Fixed so far: a poll answering the same listing no
  longer re-renders every row (it did every 5 s; four polls in a row were byte-identical), and the map's breath steps
  12 times a second rather than every frame. Each breath step used to repaint the whole treemap, 100–550 ms a frame,
  mostly weasel re-tessellating every cell's strokes, because a scene canvas layer had no `deps` and so was neither
  cached nor retained. Now (2026-12-07, unmeasured: the machine sat at load 50–60) the live cells breathe as copies on
  their own `breath` layer (`breathLayer.ts`), and the map's scene slot sets weasel's new `cache: true`, so the map
  layer should be kept while only the copies change. That option is on weasel branch `scene-layer-cache` (632ae376c0),
  ready for weasel's next batch; the dashboard's alpo link serves that worktree until it merges, then goes back to
  `~/src/weasel`. Left: measure a Scour page with live areas, idle and busy, against the numbers above.
  Also left: a listing that did change still re-renders every `DelveList` row (no memo boundary per row). Closes when
  a Scour page with live areas costs next to nothing.

- [ ] (P2) A local fixer's usage record reads its tokens from the job's last turn alone: scour fix 1's fixer, ten
  minutes and two commits, recorded 1 turn, 331 output tokens and 0.01M weighted tokens, while its `claude.json`
  `total_cost_usd` ($0.82) was right (2026-11-26). Costs stay correct; turns, tokens and weighted tokens do not.
  Closes when a fixer's record sums every turn, as a reviewer's does.

- [ ] (P2) A delve reviewer's file counter can sit at `onto: progress 0/31` for a whole pass: `text.layout`'s pass 4
  (2026-11-27) read 0/31 for its full 14 minutes and wrote nothing to `claude.json` until it ended, then logged 3
  findings, so a working pass looks hung in its log and on the Scour page. Likely cause (not checked): the files
  arrive preloaded in the prompt, so `progress.mjs` never sees a Read. Closes when a live reviewer shows it is working.
- [ ] (P2) `skills/skulkr-review-saturation` reviews `main`'s tip even for an area whose ledger is frozen at an older
  commit, so `scour ingest` refuses its report. On 2026-11-26 this happened to five of Codex's reports
  (routing.interactions, routing.interactions.actions, routing.interactions.dispatcher, routing.tools, text-dom); each
  was reviewed again by hand in a worktree at its ledger's commit. Closes when the skill learns an existing ledger's
  commit and file list without reading the ledger (say, `scour ls --ids --at`), and reviews a worktree at that commit.

- [ ] (P1) Build saturation as stages, `docs/scour.md` (designed 2026-11-25, mostly unbuilt). Closes when its
  stages run on their own and the doc is folded into the README and deleted.
- [ ] (P2) Scour ledgers' defects reach no fixer: landed ledgers under `<record.dir>/scour/` are read by no fixer
  yet. The mechanism is scour's triage and fix stages, `docs/scour.md` (decided 2026-11-25). Closes when a landed
  ledger's open defects reach a fixer and its verdicts are recorded against the registry's ids.
- [ ] (P1) Review the whole state flow end to end (asked for 2026-11-23): every state an area, lane, batch, and round
  can be in, which log line or job moves it, and what the map and dashboard show for each. The pieces were built
  one step at a time (verify, repair, early landings, capstone cycles, left-out retries), and the dashboard has
  drifted from what is running (it showed areas done while the capstone repaired them, fixed 2026-11-23). Closes
  when the states and their transitions are written down in one place, and each mismatch between that and the map
  or dashboard is fixed or filed.
- [ ] (P3) Compare fixers' cost and effectiveness with the same fixes made in an interactive Claude Code session,
  which carries the user's account-level rules a fixer never gets (fixers run with `--setting-sources project,local`,
  mostly on nodes without the user's config; decided 2026-11-22 not to send that prompt to them). Fixer side, already
  recorded: each job's `usage.jsonl` record (dollars, tokens by kind, turns, minutes), `fix.md`'s verdicts and tally,
  verify and its repairs, capstone failures laid at the branch, and calibration's later finds. Missing: (1) a way to
  hand a session the same work, e.g. `skulkr brief <round> <area>` printing the fixer's brief and findings as it was
  dispatched; (2) the session's cost, summed from its transcript's per-reply `usage` (`~/.claude*/projects/<cwd>/
  <session>.jsonl`); (3) its outcome put through the same verify, and the two diffs scored side by side. Measured so far
  (2026-11-30, by transcript): spot fix round 13 by hand cost $0.36 per fixed defect against $0.35 over 121 skulkr
  fix runs; batch 2 by hand $0.51 against $0.89 per spot fix run. Closes when
  one area has been fixed both ways and the comparison reads from a command.
- [ ] (P2) A red gate step whose output names only files no branch changed goes unattributed, so the capstone
  repair has nothing to hand a fixer and the round stays red. Round 78 (2026-11-23): icons-plugin's fixer made
  `weaselIcons.esbuild` refuse a minified library build, which broke `packages/headless`'s page build in
  `npm run build`; the log blamed only headless, so the batch sat red until fixed by hand. A fixer's verify runs only
  tests related to its files, so a consumer's build is never exercised before the gate. Closes when an unattributed
  failure is bisected over the batch's branches (rebuild without each, or rerun the failing step per branch) and the
  repair goes to the branch that turns it red. A batch of one branch, which every guided or scour fix landing is, needs no
  bisecting: lay the failure at that branch. Guided fix 171 on audio_3 (2026-12-03) went red on
  `check:audio-worklet` ("voiceProcessor.gen.ts is stale"), unattributed with one branch in the batch, and waited
  on a hand-run `npm run gen:audio-worklet`.
- [ ] (P2) A capstone cycle that lays its failures at no branch still rebuilds and gates the batch again whenever
  `main` moved during the gate (`src/land.mjs`, the repair loop's `moved` test): no repair committed and nothing was
  left out, so the rerun only adds `main`'s new commits and almost always fails the same way, costing a whole gate.
  Closes when a cycle that repaired nothing breaks out regardless of `main`, leaving the landing to merge `main` in
  as it already does for a green gate.
- [ ] (P2) A running fixer is opaque under the onto runner (raised 2026-11-23). Under the local runner the dashboard's
  job tail shows what it says, each command, commit and check as it goes, and a fleet verify's own output (2026-11-24);
  the onto runner's job logs come home only when the job ends, so its rounds show the commit count alone. Closes when
  the tail reads a running onto job's log too (`onto logs --tail`, as it already does for a local job's fleet verify).
- [ ] (P2) weasel's GUI probe always fails (found 2026-11-24): `vitest list --filesOnly … --related=<file>` dies with
  `Unknown option --related` in weasel's vitest, and a failed probe reads as needing the GUI (`needsGui`), so every
  fix's hand-back sends a GUI verify to the fleet whether or not its changes reach a browser test. Every fixer of
  round 83 did. Closes when the probe lists the browser tests related to the changed files (`vitest related` has no
  list mode; the probe may need `--changed` or a module-graph walk) and a fix touching none runs no GUI verify.
- [ ] (P2) A fix run's ledger lease vanished while the run was alive (found 2026-11-26): `scour fix` on
  ui.components.Timeline (pid 67599, run 2) took `<state>/scour/ui.components.Timeline/lock` at 02:18Z, and by 02:55Z
  the file was gone with the process still running, so the Scour page showed no live box and the map no fix outline.
  Nothing run on that area in between takes the lease (`scour report`, `scour flag`); other scour processes on other
  areas and another session shared the machine. The lease was rewritten by hand. Closes when what removes a live
  holder's lease is found (`reclaim` judging a live pid dead, or a cleanup outside `lease.mjs`) and fixed.
- [ ] (P3) The Scour page's defects table is two tables, unresolved above resolved (`defectGroupsOf` in
  `LedgerDetail.tsx`, 2026-11-26), because weasel's DataGrid cannot group rows; each sorts on its own, so a header
  click in one leaves the other as it was. Closes when DataGrid takes a public row-grouping prop (groups in a fixed
  order, sorted within, a heading row each), a weasel release carries it, and the page uses one table.
- [ ] (P2) Fix steps on the dashboard don't show progress reliably, and keep showing an error after it has
  presumably been fixed (reported 2026-11-22, not yet traced): work out where each comes from (the fixer's progress
  counter in `progress.mjs`, the map's run and lane state) and how a fixed error should clear. Closes when a fix
  step's progress tracks its work and a cleared error stops showing.
- [ ] (P3) The dashboard doesn't show an early landing (README "Early landings"): the run's `status.early` step
  reaches neither the map nor a lane, so only its gate progress shows. Closes when a run's lane shows its early
  landing's step.
- [ ] (P3) The dashboard calls weasel's `warmPrograms()` before React renders, so the map's shaders compile during
  boot (merged from `warm-programs`, 2026-11-24), but no published `@weasel-js/core` exports it yet: against the pinned
  2.0.0 the call is skipped (`dashboard/src/main.tsx`). Closes when the pin moves to a release that has it and the
  call imports it by name.
- [ ] (P2) Some jobs' `claude.json` ends up empty after skulkr has already read its usage from it: seven in blits
  nights 1–3 (2026-11-21), e.g. `nights/2026-11-21T17-02-12-742Z-round2/jobs/apps.playground/A/`, whose review-A
  usage record is complete while the file beside `.onto-fetch-cache.json` is 0 bytes. Something truncates it later,
  perhaps a second fetch into the same job directory; not yet traced. It costs money: `cameHome` treats an empty
  envelope as not home, so `--resume` pays for those jobs again. Closes when the writer is found and fixed.
- [ ] (P3) The lanes' running times (`stepText` in `clockLane.ts` and `stepsLane.ts`, drawn on the lane canvas)
  still move only when a snapshot lands, counted to the map's `generated`. The headline elapsed, a live scour's
  elapsed and a job tail's age count on between snapshots through weasel's `LiveQuantity` (2026-11-27), which is DOM
  text; a lane label is drawn, so it needs the strip to redraw once a label's text changes, timed the same way
  (`nextChangeFor` over a `Reading`). Closes when a running lane's label counts on between snapshots without a
  per-frame redraw.

- [ ] (P3) A "next round" section in the dashboard's prefs that starts a round with the settings the service's `start`
  request takes (`areas`, `only`, `nodes`, `capUsd`, `budget` `{review, match, fix}`; README "The service"), asked for
  2026-11-22. Model, effort and timeout live only in the config, so they stay out unless `start` learns them. No cap on
  a reviewer's findings: Chapman's estimate reads the overlap of two complete lists, so a truncated list breaks it.
  Closes when the dashboard can start a round with those settings.
- [ ] (P2) A model job can come home with an empty `claude.json` beside a whole `exit` and `findings.md` (round 86,
  2026-11-25: renderer.cache's match and routing.interactions.actions' B, the onto fetch noting `working tree ... is
  busy: a sync is updating it`). `cameHome` then refuses it, so a resume reruns and pays for it again, and a rerun
  review replaces the report its area's reused fixer was given (likely why cursor A reran on the first resume). Closes when a
  job's result file coming home empty is fetched again or refused at fetch, not discovered on resume.
- [ ] (P3) The Scour page's Delve list rendered two rows keyed `ui.components.IsoTile` at 12:03 on 2026-12-05, as the
  delve drain started it (React's duplicate-key warning in the dashboard's dev log): likely the area was both live and
  still above the cut, or in a plan, for one read. Closes when the list dedupes an area by id across its live, planned
  and queued rows.

- [ ] (P3) Check that reviewers told of dismissed defects repeat them less (docs/scour.md "Dismissed and found again",
  shipped 2026-12-18 at Mike's word). Before it, 431 of windease's 9,125 sightings came after their defect's dismissal,
  67 defects making them. If enough remain, next is a paragraph in windease's reviewer brief on where browser and DOM code may live,
  which covers at least four of the ten most repeated. Closes when windease's passes run since then repeat dismissed defects
  in under 1% of their sightings, or Mike drops it.
- [ ] (P2) Review trials run before 2026-12-17 graded recall on an answer key that held defects first seen after the
  ledger moved to newer code (331 of weasel's 591 landed ledgers), so their recall figures are low. `src/answerKey.mjs`
  keys them right now. Closes when their summaries are recomputed from the kept JSONL
  (`~/.local/state/weasel-skulkr/trials/`), or marked as graded on the old key.

### Moved from the handoff (2026-12-18)

- [ ] (P2) Flag a defect on Dredge for a scan that looks for the same problem elsewhere (Mike, 2026-12-15: "find defects i
  can flag for a new scan that looks for the same problem elsewhere in the codebase"). Needs a design with him: the
  reviewer's brief, seeded from the defect's claim, cause and scenario, which areas it sweeps, and where finds land.
- [ ] (P2) A dashboard page beside Scour with stats on the current repository (Mike, 2026-12-15). `skulkr loc --json` is
  the likely first content, served as the gates and lanes are; ask him what else it shows.
- [ ] (P3) Design a bug icon for defects (Mike, 2026-12-15: "workshop a bunch of different concepts. a 3/4 view of an ant
  is one idea"): several side by side for him to pick.
- [ ] (P3) An icon for estimated, unseen defects on the areas tree's Unseen head. Mocks were shown 2026-12-10, the dashed
  warning triangle recommended, a dashed lens second; Mike has not picked.
- [ ] (P3) The areas tree's group rows (`dashboard/src/saturation/ledgerTree.ts`) sum their areas' closed defects, so one
  carried between two areas of a group counts in each, and so do Dredge's counts (`corpusRowsOf`). The header counts each
  once (`src/scourTotals.mjs`, 2026-12-18).
- [ ] (P2) Scour renames stop on name clashes: weasel's `diagram-formats_1`, `gestures_1`, `labkit.loupe_2`, and
  `plot.part1_1`, and blits's `core.deep`. Each needs a new name or `--clear`, Mike's call. `scour rename` lists them, and
  the areas whose names drifted off their files.
- [ ] (P3) The dashboard has no Pause button for `skulkr scour pause` (2026-12-13).
- [ ] (P3) `DelveList` has no test for its locked rows, drawn last and kept out of the cut, drag and selection (e66f586).
- [ ] (P3) The unseen gate still stops delves beside the recent-rate price (2026-12-19). The replay's recommendation
  stopped on a floor of new defects per dollar or a budget alone; Mike's word was "do the stop rule change", and only
  the next-new gate was named off. Closes when he rules whether `unseen` goes off too.
- [ ] (P3) Read again whether fixers now fix the rule, not the case (e5e8c47, 2e7b3b7, 2026-12-17): the share of new
  windease defects whose ledger entry has `recurs`, about 10% before. Closes on a reading after some fix runs.
- [ ] (P3) Ask Mike whether skulkr's line counts (partition `maxLines`, per-kloc, pricing) should count code lines only:
  comments and blanks are 16 to 26% by `skulkr loc`. It moves cuts, so it needs a parity line.
- [ ] (P3) Weasel's kit remembering view state (Mike, 2026-12-11: "this should happen by default in weasel; i think
  there's ongoing work somewhere to support it"). None was found; proposed a `stateKey` prop and controlled
  `sort`/`onSortChange` on `DataGrid`, without which the defect and pass tables' sorts can't be kept. He has not answered.
- [ ] (P3) A second prune of weasel's degenerate-input tests, about 700 candidates in ui, audio, guides, forge,
  path-tools, labkit, and stroke (first pass ce688cefdc). Needs Mike's go.
- [ ] (P3) Calls made for Mike on 2026-12-06 and never confirmed: fix batches filled to the cap with unrelated groups
  (0f3df84), and priority 1 keeping the old pin's every-round pick (4fc5ec3). Each is one revert if he disagrees.
