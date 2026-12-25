# skulkr

Nightly blind-pair audit rounds over any git repository, configured by that repository's `.skulkr/config.mjs` (or `skulkr.config.mjs` at its root);
extracted from weasel's `scripts/skulk` on 2026-11-20.
README.md is the documentation: how a project adopts it, a run's steps, the service, the dashboard, and the
weasel cutover.

## Layout

- `bin/skulkr.mjs` — the one command (`init`, `night`, `partition`, `map`, `defects`, `tier`, `pin`, `unpin`, `jams`, `saturate` or
  `sat`, `service`, `config`, `causes`, `tenants`, `agents`, `gates`, `quota`).
- `src/defectGraph.mjs` — which findings are one defect, over rounds and landed saturation ledgers; `registry.mjs`
  writes it as `.skulkr/defects/`, `recordIndex.mjs` builds the SQLite index `skulkr q` reads.
- `src/defectCauses.mjs` — `skulkr causes`, what keeps making a project's defects (README "Recurring causes"): its command in
  `causesCommand.mjs`, the read a landing starts in `causesDue.mjs`; `askModel.mjs` is the one question it and `categorize` ask.
- `src/saturate.mjs` — `skulkr scour` (README "Scour"): the fix queue in `scourFixQueue.mjs`, what a finished job gives up in `scourRelease.mjs`, rulings in `scourRulings.mjs`, queued defects not yet read for a shared cause (`symptoms`) in `scourSymptoms.mjs`, the triage stage in `scourTriageWork.mjs` (what an area holds for it), `scourTriageStage.mjs` (its job) and `scourTriageQueue.mjs` (its queue and drain), the fix plan's batches in `scourFixPlan.mjs`, a fix run over several areas in `scourFixPool.mjs`, its one verify over several batches in `scourFixVerify.mjs`, dismissed defects found again in `scourNoted.mjs`, session mode's `next` in `scourSession.mjs` (a subagent's cost in
  `agentCost.mjs`), folding in `scourFold.mjs`, `run` in `scourRun.mjs`, prices in `scourPrice.mjs`, fleet mode's jobs in `saturateJobs.mjs`, `import` in
  `saturateImport.mjs`, `guide` in `scourGuide.mjs` (its branch read for the page in `scourGuideLog.mjs`, what opening and taking over share in `scourGuideRun.mjs`, `--take` in `scourTakeover.mjs`, groups of areas in `scourGuideGroup.mjs`, which areas a fresh drive pools in `scourHybrid.mjs` and `scourGuidePick.mjs`), `land` in `saturateLand.mjs` (`land --hand`, recording fix runs landed by hand, in `scourHandLanded.mjs`), `ls` in `saturationList.mjs`, the ledger in `ledger.mjs`, subareas in `scourAreas.mjs` and their ledger split in `scourSplit.mjs`, a ledger carried to the areas holding its files after a recut in `scourCarry.mjs`, ids and the rename table in `scourIds.mjs` (`name` in `scourNames.mjs`, `rename` in `scourRename.mjs` and `scourRenamePlan.mjs`, names drifted off their files in `scourNameDrift.mjs`), the statistics in `saturation.mjs`, the report in `saturationReport.mjs`, `scan` (a model on LM Studio listing leads, never in a ledger) in `scourScan.mjs` (its client `lmstudio.mjs`, its prompt text `scanBundle.mjs`, citations and merging `scanLeads.mjs`, its report `scanReport.mjs`, Claude judging the leads `scanJudge.mjs`, graded on `answerKey.mjs`). Nothing in rounds reads them, but for `scourIds.mjs`, which tiers and the registry read to place a renamed scour area.
- `src/` — the pipeline, plain Node ESM `.mjs` with no build. `config.mjs` holds every default and derives the
  names and regexes the rest reads; no other file may hold a project-specific value.
- `src/runner/` — the runner interface (documented in `onto.mjs`): `local.mjs`, the default, runs every job on this
  machine; `onto.mjs` runs them on an onto fleet. Jobs launch only through the runner; outside `src/runner/`, onto
  appears only where `gate.mjs` reads `onto: progress` lines out of the gate command's own log.
- `src/agentTable.mjs` — the agents table (README "Agents"): each stage's harness, model, and effort, one table for every
  project, `~/.config/skulkr/agents.json` (`SKULKR_AGENTS` in tests, which `test/agentsSetup.ts` points at no file);
  a repository's own rows over it in its state directory's `agents.json` (`SKULKR_TENANT_AGENTS` in tests);
  `skulkr agents` in `agentsCommand.mjs`, the dashboard's Agents prefs tab over it.
- `src/stops.mjs` — the gates table (README "Stop gates"): what stops a delve, kept as the agents table is, in
  `~/.config/skulkr/gates.json` (`SKULKR_GATES`) with a repository's own rows in its state directory's `gates.json`
  (`SKULKR_TENANT_GATES`); `skulkr gates` in `gatesCommand.mjs`, the dashboard's Stop gates prefs tab over it.
- `src/quota.mjs` — holding work before a Claude account turns metered (README "Quota"): the rules there, the machine-wide
  files in `quotaStore.mjs`, the wait every launch and loop takes in `quotaGate.mjs`, `skulkr quota` in `quotaCommand.mjs`.
  `SKULKR_QUOTA` moves its files; tests run with it `off` (`test/agentsSetup.ts`) or at a directory of their own.
- `src/agent/` — the agent interface (documented in `index.mjs`): what a model job runs, chosen per stage by the agents
  table. `claude.mjs`, the default, owns every `claude -p` flag and how its `claude.json` reads; `codex.mjs` runs
  reviewers, matchers and fixers on the Codex CLI, through `src/codexProgress.mjs`.
- `skills/` — agent skills that drive skulkr, linked into an agent's skills directory: `skulkr-onboard`, which puts a repository on skulkr, cuts its areas, and offers a first ranking of their priorities, `skulkr-scour`, which runs a
  scour's passes as the Claude Code session's own subagents, `skulkr-rule`, which records a session's ruling on a
  scour question with `skulkr scour rule`, and `skulkr-review-saturation`, Codex's hand-run saturation review, which ingests its report into the area's ledger.
- `briefs/` — the shipped default briefs. `examples/weasel.config.mjs` and `examples/weasel/` are a frozen copy of
  weasel's config, briefs, and control-sweep adapter, which tests use as a real project's; weasel's live config is its
  own `.skulkr/config.mjs`, with the rest under its `scripts/audit/` (2026-12-19, README "Moving weasel over").
- `dashboard/` — the standalone Vite app, its own package (not a workspace); `dashboard/README.md`.

## Commands

- One test file: `npx vitest run --maxWorkers=1 <file>`. Two or more files, or a directory, go straight to the fleet,
  never here first (a hook refuses them on this machine): `onto do --kind test --task skulkr-<name> --about "<why>"
  --expect 3m -- npx vitest run --maxWorkers=2 <file> <file> …`, after committing, since the node syncs from git. The
  whole suite is `onto test`.
- `npm run typecheck`.
- `vitest run -u <file>` takes the file as `-u`'s value and runs the whole suite: put `-u` last.

## Rules

- weasel must keep behaving as it did: a change to `src/` keeps weasel's config (its `.skulkr/config.mjs`, and the
  frozen copy in `examples/`) producing the same partition, plan, record, and map as weasel's own `scripts/skulk`,
  except where area stats
  now survive code changing outside the audits (2026-11-20, README "History follows files" and "Stale estimates"):
  - the queue's order among due areas (most lines changed since their last pass first) and the plan's listing of it;
  - which passes an area's history holds (by overlapping files, not id), so its passes' `est` and `left`, the
    record's "last left", and "never audited" for an area passes cover under half of;
  - the map's `staleLines` and pass `share`, and the rounds chart's sums, which count each pass once with its
    recorded file count.
  - the queue's order among due areas by corrected defects left first (README "Which areas"), and the map's
    `leftCorrected` and `calibration` (README "Calibration"), from 2026-11-20.
  - an area's history taken by round, and only its covering rounds (README "History follows files"): the queue's
    order, `staleLines`, settling, calibration's pairs and factors, and the record's "last left" (2026-11-21).
  - the map's queue numbers, which skip areas held by unmerged `audit<N>-<area>` branches as the plan does (2026-11-21).
  - an abandoned round's batch left out of history, carry, and calibration, and a round read from a batch marked
    `pending: 'unmerged'` on the rounds chart (2026-11-21).
  - the map's `gateRuns`, each gate run's id and its `gate.labels` label, for the dashboard (2026-11-21).
  - the map's run `leftOut` and a left-out lane's patch `why`, read from `land.mjs`'s `left out:` lines (2026-11-21).
  - reports the parsers used to misread (2026-11-21): a capitalized `Fixed <sha>` verdict counts as fixed;
    only a `##` section with a `where:` line counts as a finding, and a `## Files Read:` heading lists files read;
    `area.json`'s `questions` counts question verdicts, not the word;
    a matcher reply with braces in its prose still yields its pairs.
    From 2026-11-24, a fixer's verdict line reads as one with no sha after `fixed`, opening with its verdict
    (`fixed <sha> — claim (A)`), or with a claim that opens with a verdict's word; a source like `(A+B; …)` counts;
    and a line that only names a sha, opening the report, is no defect.
  - a branch the batch leaves out: its outcome names the conflicting paths or git's message, a merge that meets a
    lock is retried, and later rounds' batches try it again (README "batch" step, 2026-11-21).
  - `turns`, each job's model turns, on its `usage.jsonl` record (2026-11-21).
  - each area's `lastByRound` on the map, what its `last` was after each round that changed it (README "History follows
    files", 2026-11-21).
  - the map's area `last`, the pass its estimate goes by (its last covering round, corrected), for the dashboard
    (2026-11-21).
  - an area whose branch the capstone dropped, no longer held out of the queue once its round lands, since the branch is
    deleted then (2026-11-21).
  - a round's cost per area and per file (`usdPerArea`, `usdPerFile`) on its status, summary, map run, menu line
    and dashboard spend, each summary area's `files`, the record's per-file column and totals, and status's
    `estimateUsdPerArea` (2026-11-23).
  - the map's gate progress, outcomes and failures, read from the night's newest gate log rather than the first listed
    (2026-11-21).
  - an open finding listed under the area now holding its cited paths, not the id of the round that found it, and one
    carried into its new area closed once that area's fixer acts on it: the map's `openFindings` and `open`, the plan's
    "carries N open findings" line, and what a fixer is handed (2026-11-21).
  - each map pass's `fixed`, the defects its fixer's `fix.md` says it fixed, listed or extra, for the dashboard's area
    ledger (2026-11-21).
  - the map's `recuts`, each recorded round's added and split areas, for the dashboard (2026-11-22).
  - a `held:` line in the dry plan, and a refused start, while an earlier round's batch is unmerged (README "Stranded
    rounds", 2026-11-22).
  - the map's area `locked`, the round whose unmerged branch holds it, for the dashboard (2026-11-22).
  - the map's top-level `leftOut`, the branches `left-out.json` still retries, for the dashboard (2026-11-22).
  - a round that runs a capstone cycle past the first, while each leaves fewer failures, and a gate rerun once when it
    fails naming no failure (README "capstone" and "merge" steps, 2026-11-22).
  - an early landing (README "Early landings", 2026-11-22): part of a round batched, gated and landed while the rest
    still fix, its areas' outcomes reading `landed early at <sha>`, and the round's report leading with how many.
  - a failed step that is a file of tests, laid at branches by `gate.blame` reading each failing test's name, and
    weasel's blame laying a failed package lint at what biome flags or the package (README "Verify and repair",
    2026-11-22).
  - the record's `partition.json`, partitioned from the batch's tree rather than the round's frozen commit, so it no
    longer lags one landing behind `main` (README "A run", 2026-11-22).
  - reviewers' prompts carrying their area's files (`review.preload`, the default), and each pair's B starting 30
    seconds after its A (README "A run", 2026-11-22).
  - the gate overhaul (README "Preflight", 2026-11-22): weasel's verify running ci.yml's checks after its tests, with
    its counts summed over both runs and a file of checks set aside only for the checks the frozen tree fails too; the
    linters' safe fixes committed before a fixer's or repair's hand-back; the preflight on the batch's tip and the gate
    told `--no-checks` after it passes; a red result's failures run on `main`'s tip, what `main` fails too set aside
    from the capstone and landed over, and the report's `main red at` clause; and no gate rerun after a capstone cycle
    whose repairs committed nothing while `main` stood still.
  - a map lane's `repair` step running again once a `capstone:` line lays a failure at its area, and failed when that
    repair fails its verify, does not start, crashes, or does not apply (2026-11-23).
  - weasel's fixer verify running `check:unnameable --build` on the packages its changes are in, after the checks
    (2026-11-23).
  - local fixers (README "Local fixers", 2026-11-23): off by default, so weasel's runs are unchanged; the onto runner's
    job listing and progress now include the local runner's.
  - a capstone failure no branch reaches by path or import laid at the one branch that changed a path its failure's
    message names (README "Verify and repair", 2026-11-23).
  - conflict repair (README "batch" step, 2026-11-24): a branch that conflicts with the batch merged after a repair
    job resolves it, its outcome `merged after a conflict repair` and `conflictRepaired` on its `area.json`; left out,
    as before, only when that fails, with `; its conflict repair failed` on its why. The map takes a branch off its
    conflict when the log says a conflict repair merged it, or git says it is in `main` or its round's batch.
  - the run's heartbeat lines (`job …`), a fixer's `skulkr:` lines in its log, a relaunched job's log marker, and a
    running fix step's `checks`, `tests` and `now` on the map (README "Watching a run", 2026-11-24).
  - the fix job's `skulkr: verifying the fixer's commits` line before its verify, and, under the local runner only, an
    area giving up its place once it has reviewed and matched (README "Limits", 2026-11-24).
  - under the local runner only: `local.agents` model jobs at once across roles, and review slots defaulting to it
    (README "Local mode"); the map's running `repair` step naming its `job`, verify or repair (2026-11-24).
  - under the local runner only, each verify on the onto fleet where it can take it (README "Local mode"); and the
    fixer verify skipping weasel's checks where the fixer's own `checks:gate` passed at that commit with nothing left
    uncommitted (`progress.mjs --proof`, `$VERIFY_PROVEN`), for every runner (2026-11-24).
  - the preflight on the fleet under the local runner, as a verify (2026-11-24).
  - weasel's fixer brief running `checks:gate` through `{{onFleet}}`, the fleet under the local runner and as before
    otherwise (2026-11-24).
  - a resumed run's `resumed: <time>` line in its round's log, and the map showing a step that run redoes as running,
    with the earlier run's attempt at it and at the steps after it cleared (2026-11-24).
  - a model job the account's usage limit stopped waiting for the limit's reset and running again, whole, unless the
    run is stopped or past its deadline first (2026-11-24).
  - runner jobs' task names led by the project's name (`weasel-audit82-<area>-<step>`), the old form still read, and a
    fleet verify's task `<project>-verify-<sha>` (2026-11-24).
  - a reused job reporting the minutes it first took (`started` to `exit`), and the map keeping a step's first node and
    minutes over a resumed round's `on earlier` replay of it (2026-11-24).
  - a run waiting for a place asking the area limit again every 30 seconds, so a raised `limits.json` reaches it
    before an area finishes (2026-11-24).
  - tiers (README "Tiers", 2026-11-28; pins 2026-11-24): `skulkr tier <prefix> pin|normal|low|off`, longest prefix
    winning. A pinned area is picked first until it settles, then unpinned by the next real round's plan; a low one
    after every normal one, its scour delves capped at `saturate.minPasses`; an off one never, unless named. With no
    rules, nothing changes.
  - a fixer's `skulkr: says: …` lines in its log, a fleet hand-off's `skulkr: on the fleet as <task>` line in its job's
    log, and the heartbeat's `now` cut to 100 characters (README "Watching a run", 2026-11-24).
  - a fixer's report read with a summary ahead of its first finding that names no reviewer left out, so it no longer
    counts as a finding the fixer dismissed (2026-11-24).
  - settling by the depletion fit (README "Depletion", 2026-11-25): an area settles when its 95% bound leaves under
    one defect, a next pass has under a 5% chance of finding any, and none of its lines changed since its last pass,
    in place of two passes that each found at most one; the map's area `depletion` and top-level `depletionP`.
  - a resumed round's area expected to cost only what it had not spent before the resume, and one whose every model job
    came home started past the dollar cap and `schedule.stopAt` (README "Limits"); a resume taking no pass from its own
    round's record on an earlier attempt's batch; and an early landing that does not fast-forward `main` deleting its
    batch branch, its report ending `; its branches wait for the round's batch` (2026-11-25).
  - a run started by hand having no deadline: only one started with `--scheduled`, as the service's schedule and
    continuous mode start them, stops starting areas at `schedule.stopAt` (2026-11-25).
  - a Claude reviewer's log carrying `skulkr: finding {…}` lines as it writes findings, the local runner's `now` for one
    reading `found: <claim>`, and the defects list showing an unmatched round's findings so far as `reviewing`; the map
    asks onto for progress only while a running job is on the fleet (2026-11-25).
  - the map's running steps carrying `fleet`, the fleet job a `skulkr: on the fleet as <task>` line names, and
    `skulkr map --cached-jobs` and `skulkr fetch` (2026-11-25).
  - in local mode, a fixer refused `local.fleetOnly`'s commands run bare (weasel's `npm run checks:gate`) while
    `local.fleetChecks` holds (2026-11-25).
  - weasel's record moved from `docs/audits/` to `.skulkr/` (`record.dir`, with `formerDirs: ['docs/audits']` so
    recuts and unmerged batches still find rounds recorded there), and its ledger row naming `.skulkr/round-<N>/`
    (README "Adopting it", 2026-11-25).
  - weasel's record commit and each saturation landing writing `.skulkr/defects/` (README "The defect registry",
    2026-11-25); open findings unchanged.
  - weasel's scour ledgers landing under `.skulkr/scour/` on a `<prefix>-scour` branch, those under `.skulkr/saturation/`
    still read and moved by their next landing, and `scour ls --ids` (README "Scour", 2026-11-25).
  - a verify's log line naming its tests, test files and what `--changed` took as affected, and how many tests failed
    (2026-11-27); and weasel's verify running vitest through `onto adapt vitest` where onto is on PATH, so its log
    carries `onto: progress` and `onto: tests` lines beside vitest's own output (2026-11-27).
  - a Claude reviewer's log carrying `skulkr: says:`, `reads`, `searches`, `lists` and `uses` lines as it works, so a
    preloaded reviewer shows progress before its findings (2026-11-27).
  - weasel's fixer brief running `check:size` before any test, and its verify running it first and stopping there when
    it fails, unless the fixer's `checks:gate` passed at that commit (2026-11-27).
  - a landing whose `main` moved during its gate merging it in without gating again, unless the merge conflicts,
    its `batch:` line saying so (README "merge" step, 2026-11-30).
  - weasel's registry closing a scour ledger's defects by its committed fix records and rulings (docs/scour.md
    "Close", 2026-11-28), and the index's `resolved_fix` and `resolved_ruling`.
  - weasel's scour areas cut into subareas by `saturate.subareas.arms`, a delved parent's ledger split among its parts,
    and the registry reading a part's ledger as its partition area's (docs/scour.md "Subareas", 2026-11-28).
  - a scour fix run's landing committing its area's ledger under `.skulkr/scour/<area>/<commit>/` with its record, so
    the registry closes its fixed defects (docs/scour.md "Landing", 2026-11-29).
  - scour fix runs that reach their landing within `saturate.landWait` of each other landing in one batch (docs/scour.md
    "Landing train", 2026-11-29).
  - a fixer's `skulkr: commit` lines counted from the commits git made once each commit command returns, so a commit
    made through a shell function whose trailer is a variable (`Defect: $3`) counts its defects (2026-11-30).
  - weasel's GUI probe listing browser tests by `vitest list --changed {base}`, since vitest 5 rejects `--related` and
    the probe's failure ran the GUI part on every verify; a listed story file counts as a GUI test (2026-11-30).
  - a landing's jobs, preflight, gate, frozen-tree checks and capstone and conflict repairs, run with `ONTO_PRIORITY=1`,
    ahead of fixes' in onto's queue (README "Runners", 2026-11-30).
  - a conflict confined to Markdown merged by `git merge-file --union` with no repair job, its merge commit carrying a
    `Union-merged:` trailer (README "batch" step, 2026-11-30).
  - weasel's fixer brief no longer running `checks:gate`, its verify running the checks on the fleet instead: spot fixers
    spent most of their session blocked on it, often past the prompt cache's life (2026-11-30).
  - the map's `handFixes`, weasel's batches fixed by hand, read from git (docs/scour.md "Spot fix rounds", 2026-11-30).
  - Chao2, and so the stop rule, the queue's price and order, and Left and Chance, counting every pass again, a spot
    fix discarding none (README "The report", 2026-12-03); a delve's pass limits count passes since a spot fix last
    changed the area's own files, not any move of `main` (2026-12-03).
  - `scour halt`, a live delve ended after its pass or a fix run after its batch (docs/scour.md "Canceling", 2026-12-02).
  - a batch over weasel's `check:size` caps landing with `scripts/check-size.allow.json` raised to what it measured, a
    `fit:` line saying so, by `gate.fit` before each gate, rather than failing the gate (Mike, 2026-12-02); and a failed
    `check:idle-deps` laid at the package declaring the unused dependency (2026-12-02).
  - a capstone failure whose message names a path from a node's tree root (`/…/weasel-wt1/packages/…`) laid at the one
    branch that changed that path, as one naming the repository path is (2026-12-02).
  - a scour landing's records reading a `fixed` verdict whose commit the batch reverts as `not fixed` (docs/scour.md
    "Landing", 2026-12-03).
  - a fixer handed a `fix` ruling's direction on a defect of any size, not only a `design`-sized one (2026-12-03).
  - a failed step `gate.blame` lays at no branch laid at the one branch that changed a path its failure's message names
    (README "Verify and repair", 2026-12-03).
  - a landing whose `main` moved after its batch's last catch-up merging the batch into `main`, its report reading
    `main merged the batch at <sha>`, rather than failing to fast-forward (README "merge" step, 2026-12-03).
  - weasel's `check:size` advisory, never failing a run (Mike, 2026-12-03): its fixer verify no longer stops on it, and
    weasel's `gate.fit`, which raised the allowlist after a size failure, is gone.
  - a delve paused at `stopSeen` in an area with `saturate.spotWhole` (3) open defects or more queued whole at the head
    of the fix queue rather than held for a spot fix by hand, and a held area whose spot defect settles with that many
    open kept queued whole (docs/scour.md "Spot fixes", Mike, 2026-12-04).
  - a delve that stops by any gate but `stopSeen` with defects open queuing its area at the fix queue's end, below the
    cut (docs/scour.md "Stages", Mike, 2026-12-04).
  - a scour landing's eject retesting the rebuilt batch with the preflight alone and landing when it passes, and a
    failure whose probes beside the blamed commit read differently a second time landing as flaky (docs/scour.md
    "Ejecting", Mike, 2026-12-04).
  - the scour estimate taking Chapman between two sources where it leaves more unseen than Chao2 pooled, so the stop
    rule, the queue's price and order, and Left and Chance with it (README "The report", Mike, 2026-12-04).
  - a repair (capstone, conflict, or a fixer's verify) streaming through the fixer's progress filter, so its log
    carries `skulkr:` lines and a commit counter as it works, and the tree it runs in staged with the filter
    (2026-12-05).
  - the going rate the per-defect limit is a multiple of taken as the median of the mature areas' next-defect prices,
    not the cheapest, and so the stop rule and the queue's price with it (README "The per-defect limit", Mike, 2026-12-05).
  - a failed postbuild `check:unnameable` run again on `main`'s tip over the packages it named, so one `main` fails too
    is set aside, and a failed step the check on `main` cannot run named as not checked (README "Preflight",
    2026-12-05).
  - weasel's fixer, and every shipped fixer, repair and conflict brief, running its test files in one call, on the
    fleet under the local runner (`{{onFleetTests}}`), rather than one call per file here: per-file vitest startups
    on a loaded controller took 7 minutes for one fixer's check (Mike, 2026-12-05).
  - a guided fix run's `--land` running the fixer verify on its branch before waiting for the merge lock, refusing to
    land on a failure it owns, and its landing skipping the preflight once that verify passed; weasel's fixer brief
    naming `getOwn`/`setOwn` and `check:proto-index` (docs/scour.md "Guided fix runs", Mike, 2026-12-06).
  - a gate's first capstone cycle starting its repairs beside `main`'s check of its failures, a repair whose every
    failure `main` has applying nothing, and the gate after a cycle whose every repair passed its verify running the
    checks itself with no preflight (README "Preflight", Mike, 2026-12-06).
  - a red landing giving up the merge lock while its capstone repairs run when another landing waits, and taking it
    back ahead of any landing that never gave it up (README "merge" step, Mike, 2026-12-06).
  - priorities (README "Tiers", Mike, 2026-12-06): `skulkr tier <prefix> 1-5|off` in place of pin, normal, and low
    (still taken as 1, 3, and 5); rounds, `scour run`, and the fix queue take areas by priority first, and the plan
    marks an area off the default `(priority N)`. With no rules, nothing changes.
  - a guided fix run's `--land` refusing a verify that timed out or never ran, after running one that never ran once
    more in a fresh job, rather than landing it with the preflight (docs/scour.md "Guided fix runs", Mike, 2026-12-06).
  - the per-defect limit, the going rate, the opening price, and each area's next defect priced by the passes of the
    sources the delve runs, and `ls`, the dashboard, and the queue pricing each area by the sources its next delve
    would run (`delveRulesFor`; README "Pricing by source", 2026-12-06).
  - under the local runner only, a verify job of its own (a guided landing's, a repair's) starting its GUI part on the
    fleet beside its plain part, as a fixer's job does, rather than after the plain part passes (Mike, 2026-12-06).
  - a landing's leader no longer waiting for fix runs about to land (`saturate.landWait` 0, was 420), only for the merge
    lock and combining landings, riders still boarding meanwhile (Mike, 2026-12-06).
  - `saturate.minPasses` 3, was 5, and a landed fix run moving its area's ledger onto the landed code, its own passes
    restarting there as after a spot fix, so a delve after a fix run reviews the fixed code and runs its minimum
    again (README "Delving", Mike, 2026-12-06).
  - under the local runner only, a job's fleet hand-off named after the local job running it
    (`weasel-scour-fix-311-<area>-b1-verify-<sha>`, was `weasel-verify-<sha>`; a scour run's job tasks lost their `audit` prefix the same day), so the fleet's listing shows its
    round and area (Mike, 2026-12-06).
  - a spot defect with a `fix` ruling settled by the landed fix run or registry entry that fixed it, where the ruling
    used to hold its area on the fix queue for a spot fix (docs/scour.md "Spot fixes", Mike, 2026-12-06).
  - an area's priority and its ignoring apart (README "Tiers", Mike, 2026-12-07): `tier <prefix> off` and `on` keep its
    priority, a priority leaves it ignored, and the map gives an off area its priority beside `tier: 'off'`.
  - a guided fix run's `--land` taking its own branch whose verify failed at its current tip and verifying it again in a
    fresh job, rather than stranding it on `no verified fix branch to land` after a flaky failure (2026-12-07).
  - a guided branch that merged `main` verified as one commit of its tip on the `main` it merged, rather than its own
    commits replayed there, which do not apply where the merge resolved a conflict (2026-12-07).
  - a split or a carry moving every defect of its donor, closed ones too, each closing in its receiver as it closed in
    its donor (a fix run's verdict, a ruling, or the registry's line there), and the fix queue taking only receivers of
    an open one; the registry reading a landed ledger's carried defect as the one it was in its landed donor, its fix
    word read through it; and `scour carry --closed` bringing what earlier ones left behind (docs/scour.md "Carry",
    Mike, 2026-12-07).
  - a split's part or a carry's fresh receiver counting its parent's passes since that parent's code last moved toward
    the stop rule's pass limits (`minPasses`, `max`) until its own code moves, so it delves no minimum again
    (docs/scour.md "Subareas", Mike, 2026-12-07).
  - a guided batch's `not fixed`, which says only that no commit named the defect, leaving its registry line open
    rather than `declined` (Mike, 2026-12-07).
  - the GUI probe run on the fleet where the verify runs there, and a removed worktree kept as one of up to 4 spares
    under `.worktrees/.spare-<k>` that the next tree is checked out from (`src/treePool.mjs`; Mike, 2026-12-07: "everything
    should be running on the fucking fleet").
  - a scour landing train boarding until its leader takes the fleet gate, and so landing the runs that reach their
    landing while another tenant's gate runs in its batch (docs/scour.md "Landing train", Mike, 2026-12-07).
  - a landing's fast-forward carrying uncommitted edits in the main checkout along, refused only where they touch a
    file the landing changes or it takes a merge commit (README "Landing", Mike, 2026-12-07).
  - each tenant's gates queued in a fleet queue of its own, so weasel's landing gate and review holds no longer wait on
    another tenant's gate (README "Continuous rounds", Mike, 2026-12-07).
  - weasel's reviewer taking every value the declared types accept as valid input, however unusual, and a value weasel
    should not accept as a type to narrow; and its fixer narrowing types before adding a runtime check, a check only
    where untrusted input enters and never on a per-frame, per-render, or per-element path, and fixing a defect where its
    wrong value or state first arises rather than guarding where it does harm (Mike, 2026-12-08).
  - every area with defects open to fix listed on the fix queue (`queue ls`, the Scour page), queued or not, after the
    queued ones and below the cut, so the drain takes none it did not (docs/scour.md "Fix queue", Mike, 2026-12-08).
  - under the local runner only, a verify job's own timeout outlasting its fleet check's alarm and that alarm's queue
    allowance (60 minutes for weasel's, was 45), so a check that runs long reads as timed out rather than never
    launched and launched again (2026-12-08).
  - a landing train letting go of the fleet gate it took while boarding whenever it waits for the merge lock, so a
    landing holding the lock and waiting for that gate no longer deadlocks it (docs/scour.md "Landing train",
    2026-12-08).
  - a train's rider landing alone after a red train keeping the capstone repair the train put on its branch, rather
    than reset to its tip from before boarding (2026-12-08).
  - `skulkr jams`, and jams in the service's log and status, the menu bar's problems and `scour drive ls` (README
    "Jams", 2026-12-08).
  - a fix run whose landing ends red repairing its branch for the last gate's failures and landing again, up to
    `saturate.relands` (2) times (docs/scour.md "Landing", Mike, 2026-12-08).
  - a carry's donor that keeps its area queuing on the fix queue, right after itself, the receivers taking open defects
    from it, as a retiring donor's place goes to them (docs/scour.md "Carry", Mike, 2026-12-08).
  - a defect carried in from another area counted as no find of the pass that first sights it in its receiver: the
    Cycles table's New, a pass's `new`, and the opening price (weasel's $0.619 to $0.636 a defect); calibration still
    counts it, as Chao2 does (Mike: "you decide for each case", 2026-12-09).
  - a guided run or group taking its areas off the fix queue as it opens, as a fix run does, so an area it fixed whole
    no longer lingers there with nothing open, and a ruling queuing no area such a run holds (2026-12-09).
  - the fix queue's `blocking` defects, and so a row's spot mark, leaving out a defect a fix run, hand fix or registry line has
    fixed, not only one a ruling closed (2026-12-09).
  - a settled spot fix no longer bumping its area to the head of the delve queue, and the Delve queue's spot mark gone
    (docs/scour.md "Spot fixes", Mike, 2026-12-10).
  - the fix plan leaving out a defect the registry closed as declined, dismissed, duplicate, filed or moved, as every
    count already did, and one ruled `fix` that a fix run started after the ruling has since fixed (weasel: 56 dismissed,
    38 filed, and `svg.part4_5` D4 and D10, 2026-12-10); each defect's state served by `scour ls --json` (Task 3 of the
    one fix model, 2026-12-10); and a `fixed` verdict from a batch no verify passed (not guided, with commits) open
    again, in the plan and the served states (weasel: none of its 864 batches, read 2026-12-10).
  - History's fix runs one row per run over all its areas, counted from its defects' states (`tally`, `result`), an
    older run's row counting what a later run settled since as `later`, not as its own; the fix queue's rows carrying
    their area's `tally` and `questions`; and `scour drive ls` printing each run's tally (weasel: 494 run rows for 725
    area rows; queue order unchanged, 2026-12-10); a live fix row's `areaOpen` its tally's open, its run's unlanded
    fixes no longer among them (2026-12-10).
  - a fix run's `stage` and `landingSince` written on its record by its landing, `landed` or `ended` as it ends, and
    read by the landing panel, the combining check and the train's `--land` wait in place of its log's text; a stage a
    dead process left mid-landing (not `fixing`, which a guided run between sessions holds with no lease), and an old
    record finished without landing, read as `ended`; a reland repair named on the panel while it runs; the committed
    record copy carrying neither (docs/scour.md "The run's stage", 2026-12-10); a run `main` took read as `landed`
    whatever stage its record holds (a stacked run a later landing carried, a stop after landing), a `--land` starting
    at `verifying` with a fresh `landingSince`, and a landing's stage worn by the areas of its run, not its process
    (2026-12-10).
  - the Scour page drawn from the served defect states and tallies (2026-12-10, one fix model Task 6): `scour ls --json`
    serving each ledger's `tally` beside its `states` (both null for a set-aside ledger) and History a run's `byArea`
    shares; the page's own derivation of a defect's state gone; a defect fixed on an unlanded branch counted apart from
    the open on the queue, map, hero and header (the fix queue's Fixed (unlanded) column) rather than as open; one live
    row and one card per fix run over several areas, grouped by run rather than by a guided group's branch; every count
    of closed defects labeled Closed, and the header's fixes not yet landed a stat of their own.
  - cost to find and to fix kept apart (docs/scour.md "Guided groups", 2026-12-10, one fix model Task 7): each ledger's
    `cost` served (`fixUsd`, `perFound`, `perClosed`; finding stays `costUsd`) and each History run area's `usd` in
    `byArea`; the yield grid's fixing per defect over the defects the area's own runs closed, by landing or their own
    dismissal, rather than its `fixed` verdicts (weasel: $0.29 to $0.36, 4,661 closed against 5,867 verdicts, 82 areas'
    figure moving); the Cycles table's fix Spent an area's share of a run over several areas (weasel's 64 such runs:
    $1,846.31 over their cells, now $426.50); a guided group's session split by the defects each area closed (fixed or
    dismissed), by those it held only where it closed none (was always by held; $34.59 of weasel's $426.50 in groups
    would have moved). Total fix spend unchanged ($1,679.74).
  - a guided session's `scour drive <area> ask Dn "…"` recording that defect's verdict as `question` where no commit
    names it, rather than `not fixed` (docs/scour.md "Guided fix runs", Mike, 2026-12-10).
  - a split's or carry's History line recording `by`, what started it, `cause`, the cut and the areas it regrouped, and
    each moved file's lines, the split's part's files too; an older line's lines read from git and its why from `scour
    why` (docs/scour.md "Subareas", Mike, 2026-12-11).
  - a split's part or a carry's fresh receiver under two passes of its own priced from the passes it inherited, each
    one's cost scaled by `(lines / carried.lines)^0.32`, and `carried.lines` kept on new splits and carries
    (docs/scour.md "Subareas", Mike, 2026-12-11; weasel: 443 to 527 of 668 areas priced, going rate unchanged at $0.636).
  - the delve and fix drains passing over an area another scour holds (a guided fix waiting to land, a delve), leaving it in
    the cut, where the delve drain started it, failed on its lock twice, and stopped (windease, 2026-12-14).
  - a second drain of a queue refusing to start while one is live, rather than taking its record and leaving the first
    running unrecorded (2026-12-14).
  - the delve queue and `scour ls` judging a split's part or carry's receiver by the passes it inherited, as its delve
    does, so one they settle is stopped rather than heading the queue as never delved, its delve starting and stopping at
    once each time the cut takes the queue's head (windease's throttle and snapshot, 2026-12-14).
  - a split's part or carry's receiver whose files changed after its donor's passes reviewed them counting those passes
    as before its code moved, so it delves its minimum again, where it inherited them as passes on its current code when
    the fix run that moved them had not yet moved its donor's ledger (2026-12-14).
  - a spot defect settled by the same closed state the Scour page shows (`defectState.mjs`), so a dismissal after a failed
    verify, a move, and any closing registry line release its paused delve too (2026-12-14).
  - the delve drain starting each area with `--at-least 1`, so an area queued by hand delves once whatever its stop
    gates and pass limits say (docs/scour.md "Delve queue cut", Mike, 2026-12-14).
  - a delve, ingest or fold whose ledger reviews code without a landed fix of one of its defects (a split's part or a
    carry's receiver made before its donor's fix landed, or a landing from before landings moved ledgers) moving the
    ledger to `main` first, as a landing does, so its passes restart there (windease's throttle, Mike, 2026-12-14; 27
    of weasel's ledgers, 8 of blits', 3 of windease's).
  - the delve queue keeping an area a fix run holds, marked locked, rather than leaving it out (Mike, 2026-12-15).
  - a guided group's landing riding an open landing train, its areas landing in the leader's batch, rather than landing
    alone in a batch of its own (docs/scour.md "Landing train", Mike: "land all these fucking queued fixes", 2026-12-15).
  - a finding on code holding a defect's landed fix no longer folded in as that defect's sighting but kept as a new
    defect whose `recurs` names it, and `scour unsight` taking such sightings already made out of every count, so Chao2,
    the stop rule, the queue's price and order, and the `stopSeen` gate with them (docs/scour.md "Fixed in the code
    reviewed", Mike, 2026-12-15).
  - a round fixer's verdict read as a scour fixer's is (`verdictIn`), its first verdict after its source: weasel's 118
    `duplicate of …, fixed <sha>` lines count `duplicate`, not fixed, 2 `not a defect` lines `duplicate`, and 5 `(no
    longer applies) … fixed in <sha>` lines `not a defect`, 125 of 4,753 verdicts in 602 round `fix.md`s, 9 areas'
    tallies with them (Mike: "i don't care", 2026-12-15).
  - the preflight passing as a verify does, exit 0 with no test file counted failed, rather than on exit alone
    (`gateVerdictOf`, 2026-12-15); the gate's rerun after a run naming no failure unchanged.
  - each delve reviewing `main`'s tip, its ledger moved there first and the move kept in `drifts` with the share of the
    area's lines unchanged (`kept`) and its files taken from the partition at the tip, a fix run's move too, each earlier pass counting toward the stop rule's pass limits by the share of the
    code it read still standing; and a defect ruled `fixed --in <sha>` fixed in the code a pass reviews where that commit
    holds the sha, so the matcher never sights it there and `scour unsight` takes such sightings out (docs/scour.md
    "Following `main`", Mike, 2026-12-15: 40 of weasel's 168 placeable `fixed --in` defects were found on code from
    before their fix).
  - a split's part or carry's receiver whose files changed since its donor's passes read them weighing those passes by
    the share of its lines still standing (`carried.kept`), not counting none of them, unless a fix run of the donor
    landed in between (Mike, 2026-12-15).
  - every delve running `saturate.delveMin` (3) passes before any stop gate stops it, `max`, a dollar cap and the spot
    fix pause still stopping it sooner (`scour gates --per-delve`, README "Stop gates", Mike, 2026-12-15).
  - a set-aside ledger served its defects' states, from the fix runs and rulings on its own commit, its tally still
    null, so the Dredge corpus no longer reads its closed defects as open, and the Scour page folding its rows into the
    area's Unresolved and Resolved groups with their cycle on each id (`c1 D4`; weasel: 161 set-aside ledgers, 1,350
    closed and 182 open; Mike, 2026-12-17).
  - a fixer handed the fixed defects a recurring one follows, and its brief, weasel's and the guided one too, having it
    state the rule a defect breaks and check the rule's other inputs and places (docs/scour.md "Fixed in the code
    reviewed", 2026-12-17).
  - a model job a usage limit stopped parked until the reset its refusal names, launching nothing meanwhile and its run
    keeping its lease and lane, rather than trying again every 15 minutes, as from 2026-12-18; a halt, a stop, or a round's
    deadline ends the park, a job under the merge lock is not parked, and a reset just passed is not taken for tomorrow's
    (README "Limits", Mike, 2026-12-24).
  - a defect ruled not a defect and sighted again since left out of every estimate and price (Chao2, the stop rule, the
    queue's price and order, Left and Chance, the going rate), and its area's scour reviewers told its claim and the
    ruling's reason (docs/scour.md "Dismissed and found again", Mike, 2026-12-18).
  - the next defect's price read from the last three passes' cost and new defects, a prior of half a project's
    first-three-pass rate counted as one pass more, in place of Chao2's calibrated expectation over five; so the stop
    rule's price gate, the going rate, the queue's price and order, and next yield with it; and the next-new gate
    switched off by default (README "The price of the next defect", Mike, 2026-12-19).
  - a verify's failing file set aside with no frozen-tree check where `main` changed it since the verified tree and
    the fix's commits do not touch it; frozen-tree answers kept on disk by tree, so no later context asks again; the
    check running `checks.verify.baseline.command` where given (weasel's from 2026-12-19); and a scour fix run's
    stacked batch merging a moved `main` into its tip first (README "Verify and repair", Mike, 2026-12-19).
  - a conflict repair's and a scan prove's jobs named by their own stage, `conflict` and `scanProve`, where they read
    `repair` and `fix`: their dispatch lines, `usage.jsonl` role, and the record's dollar-ceiling list (README "Agents",
    Mike, 2026-12-20); a trial matcher on Codex priced as `match`, where it read $0.
  - the triage stage (docs/scour.md "Triage", 2026-12-20): a queue, drain and model job of its own (`agents.triage`,
    `budget.triage`, `saturate.triageLanes`), never started unasked, so with its drain not started nothing changes; the
    fix plan's module renamed `scourFixPlan.mjs` (no behavior), and `scour symptoms` and bare `scour rule` ending with a
    pointer to `scour triage ls`.
  - pooled fix runs (docs/scour.md "Pooled fix runs", Mike, 2026-12-21): the fix drain widening a small area to the
    areas a guided drive on it would pool and fixing them in one run, one batch and one branch, counted as one lane;
    `trailerDefectsOf` reading a `Defect: <area> D3` line as `<area> D3`; and a fix run of several batches verified
    and repaired once, over all its commits, after its last batch (docs/scour.md "One verify a run"), each batch's
    `verify` that verdict, marked `once`.
  - `scour ls --json`'s `totals.buckets`, each defect not closed in one of untriaged, questions, open, ejected, fixing,
    and unlanded, which the Scour page's header shows in that order, and a fix queue row's `untriaged` its unread
    defects alone, no longer those awaiting a ruling (docs/scour.md "Ejecting", Mike, 2026-12-21).
  - the agents table (README "Agents", Mike, 2026-12-21): each stage's harness, model, and effort read from
    `~/.config/skulkr/agents.json` at every use, its built-in rows what weasel's config gave, so weasel's job lines are
    unchanged; the config's `agent`, `agents`, `saturate.matcher`, `saturate.sources`, `claude.models`, `claude.effort`,
    `codex.models`, and `codex.effort` refused, limits.json's `delveSources` and the Runs tab's sources gone, and a
    stage that borrowed another's harness or model (triage fix's, causes fold's) now on its own row.
  - a fix awaiting its run's one verify shown `checking` and counted fixing while the run is live, and waiting once it
    died, where it read `not fixed` and open; and a defect a live run has out shown as out, whatever an earlier run said
    of it (Mike: "too alarming of a state to use as a proxy for not loaded yet", 2026-12-22).
  - a repair of a failing verify checked by `checks.verify.repair` alone, what failed and the repair's own changes, in a
    job of its own, not the whole verify again; weasel's `check:unnameable` failure in a verify named as a failed step,
    so no set-aside test file passes it (README "A repair's verify", Mike, 2026-12-22).
  - a bump going first among the areas above its queue's cut, where there are any, not only among those below it
    (docs/scour.md "Bumps", Mike, 2026-12-22).
  - the stop gates read from the gates table, a machine's rows under a repository's own, in place of `stops.json` and the
    config's stop keys (README "Stop gates", Mike, 2026-12-24).
  - a repository's own rows over the agents table, `agents.json` in its state directory, set by `skulkr agents --tenant`
    and the Agents tab (README "Agents", Mike, 2026-12-22). With none, nothing changes.
  - a row of either agents table holding only the fields set in it, a model or effort it leaves out following the table
    behind it on the same harness, set by `--model inherit`, `--effort inherit`, and the Agents tab's **Project default**
    (README "Agents", Mike, 2026-12-24). A whole row, as every file held before, runs as it did.
  - every Claude job refused a kill by name, pattern, or process lookup, by a hook its line passes in `--settings`
    (`src/agent/noPatternKill.mjs`), and told so in its system prompt (README "Agents", Mike, 2026-12-22).
  - a defect ruled `fix` together with others, as one cause's, shown `symptom`, naming the others, and one ruled `fix`
    alone or flagged by hand `to fix`, was `flagged` (docs/scour.md "Rulings", Mike, 2026-12-22).
  - a pooled fix run's batch, while out, showing every one of its areas' defects at the stage the shared job has them, where
    they stood as before the run; its lease's batch carries `pool` (docs/scour.md "Pooled fix runs", Mike, 2026-12-22).
  - `scour ls --json`'s `formerIds`, every id scour's areas gave up, by the id each has now (docs/scour.md "Names", Mike,
    2026-12-23).
  - a triage job's log kept in its ledger's `scour.log` and `jobs/triage/` while it runs, its model streamed through the
    reviewers' progress filter, and the ids it was handed on its lease, for its card (docs/scour.md "Triage", Mike, 2026-12-23).
  - each scour pass's `model` on its ledger's occasion, the models that reported a defect (`models`, by source) and each
    pass's `model` in `scour ls --json`, and the index's `occasions.model` (Mike, 2026-12-24).
  - a Claude job held while its account is at 80% of its 5-hour or weekly limit or in overage, one running when its
    account turns to overage stopped and its work dropped, and a delve that ran metered waiting where it used to stop;
    every Claude job streamed through the progress filter (README "Quota", Mike, 2026-12-23). With no limit near, jobs
    start as before, except that with no reading in the last 15 minutes they wait for the first one's.
  - an account whose holds are turned off (`skulkr quota holds <account> off`) never held or stopped (README "Quota", Mike,
    2026-12-24). With none off, nothing changes.
  - a landing lending the merge lock while its capstone repairs run to a landing that comes to wait at any time, not only one
    waiting as they start, and refusing a conflict repair it needs under the lock while its account is held (2026-12-24).
  - a triage job waiting half a minute for a locked git index before its model runs, ending there at no cost if it is still
    locked, and as long again as its rulings are committed; the triage drain held while such a lock is over 30 seconds
    old, and a job a lock failed not counted against its area (docs/scour.md "Triage", 2026-12-24).
  - a failing verify whose log matches `checks.environmental` (by default alpo serving a library from the node's own
    checkout) read as environmental and unrun, its failures not laid at the branch and no repair paid for, and
    `checks.verify.env` exported before every verify command and the probe (README "Verify and repair", fix 1693,
    2026-12-24). weasel's config sets neither, so only a log naming alpo's `serving` line reads differently.
  - a landing whose `main` was already ahead of the remote's with commits skulkr did not make (changing a path outside
    `record.dir`, or the config file) fast-forwarding `main` but holding its push, its report saying `held the push:`
    and how many (README "merge" step, weasel 2026-12-24). Even with the remote's, it pushes as before.
  - a `fix` ruling over several defects read as one fix with an id (`F252`), its open symptoms never split between
    batches, handed to the fixer as one entry, and counted once in the fix queue's order, `spotWhole`, and every open
    count; `--defects` taking a symptom's open fellows along (docs/scour.md "One fix per cause", Mike, 2026-12-24).
  - the fix drain passing over an area until triage has read it, triage taking the areas above the fix cut by itself, and
    a failed triage job counted against its unread defects too (docs/scour.md "Triage", Mike, 2026-12-24).
  - jobs on this machine run under the Claude account the agents table sets, a repository's over the machine's, read as each
    job starts, a held or parked job going on once moved to another; a lease's badge following each job; and a job on plain
    `~/.claude` run with `CLAUDE_CONFIG_DIR` unset (README "Agents", "The account", Mike, 2026-12-24). With none set, jobs
    keep the account their run was started under.
  - with none set, a queue's drain and the jobs it starts run under the account the dashboard was last started on, read as
    each job starts; and `--account` on a drain, a landing of several areas, or a delve that pauses for a spot fix reaching the
    commands it starts (README "Agents", "The account", Mike, 2026-12-24). With no dashboard recorded, nothing changes.
  - `partition.aliases`, import prefixes `chunkBy: 'imports'` follows besides relative paths (README "Cutting the areas",
    2026-12-24). weasel's config sets neither, so its partition is unchanged.
  Everything else stays at parity.
- Never run a real round from here against a project without being asked: a run spends money and fast-forwards
  that project's `main`.

## Todo list

Open work lives in `docs/TODO.md`. Search it rather than reading it whole once it grows; retire an entry in the
change that finishes it.

`docs/HANDOFF.md` holds only work in flight: cut a section in the change that finishes it, first moving any open item or
trap it alone records to `docs/TODO.md` or the doc it belongs in (Mike, 2026-12-18).
