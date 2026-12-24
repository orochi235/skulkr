# Handoff

For the next session in skulkr: what is in flight and what waits on Mike. Open work lives in `docs/TODO.md`; this
file only points at it. Check each claim against the tree, and cut a section once nothing in it is live.

## State

On `main`. Other sessions work in this checkout: stage by file, never a directory. Where another session has uncommitted
edits in a file you change, commit only your own hunks through the index (`git hash-object -w`, `git update-index
--cacheinfo`). Open guided runs: `skulkr scour drive ls --tenant weasel`, from `~/src/weasel`. Live jobs: `pgrep -fl
"skulkr.mjs scour"`.

The rulings form is https://claude.ai/artifact/LPoD5q9KPHGmNDNksDoVAd. q01, q10, q35, and q37 still hold answers there
though each is decided and in the code: leave them.

## Account quota (2026-12-23): Tasks 1 to 4 built on a branch

Mike's requests, 2026-12-23, evening, in order:

- "we're fine for now. i mainly want to prevent metered usage"
- "can we wire it into the skulkr server? so that it keeps track for any agents it's connected to?"
- "wait and resume for 5-hour limits; stay paused for weekly"
- "yes, stop jobs in overage, write it up"
- "can we show the basic percentages as small items in the center of the topbar?"
- "ok go", to the plan and to building it natively: one session does every task, then one fresh reviewer reads the branch.

Spec: `docs/superpowers/specs/2026-12-23-account-quota-design.md`. Plan: `docs/superpowers/plans/2026-12-23-account-quota.md`, seven
tasks. The number it moves: metered dollars on a Claude account, which must stay at zero; once merged, `skulkr quota` shows any overage.

- **Where:** branch `account-quota`, worktree `~/src/skulkr/.worktrees/account-quota`. Live drains load `~/src/skulkr` at each start,
  so never build in that checkout. The ledger, with every ruling made so far, is
  `.superpowers/sdd/2026-12-23-account-quota/progress.md` in the worktree (git-ignored: do not clean it before the final report).
- **Done:** Tasks 1 to 4 (rules and store, the overage stop, the hold before each launch, the queues and loops). The whole suite,
  dashboard included, and the typecheck passed on the fleet at the end of Task 4 (`onto test` from the worktree).
- **Next:** Task 5 (`skulkr quota` and the docs), then 6 (the dashboard) and 7, with superpowers:executing-plans: run its `task-start`
  for each brief. `main` has moved since the branch began, in the dashboard and `CLAUDE.md` too: merge it into the branch before Task 6.
  The worktree's `dashboard/` has no `node_modules`, so install there before running its tests here.
- **For the docs in Task 5,** what the code does beyond the plan: quota lines are taken out of the kept log; a hold or halt wakes a waiter at
  once; `scour halt` takes a one-batch fix run while it is held; `--metered` with `--fleet` turns holds off too; with `SKULKR_QUOTA` set,
  thresholds live in `<that dir>/limits.json`; and after an overage hold is cleared, only a job's own reading counts as recent.
- **Ask Mike before merging to `main`** (Task 7). The final review is by one fresh reviewer, over the whole branch.
- The dashboard's bar shows percentages alone. Mike asked for the time to the 5-hour reset (`34% 3h2m`) in Claude Code's status line,
  and was asked, without an answer yet, whether the dashboard should have it too.
- A missing limit is left out along with its separator, in Mike's words "omitted entirely, as is the separator".
- PW has overage allowed (`overageStatus: allowed`), so passing a limit there bills. Never try to produce overage.

## Dashboard asks (2026-12-23): one not started, and a question on onto

Find what shipped with `git log --grep='^scour page' --since=2026-12-23`. Mike has not said yet whether the look is right:
small priority icons before area names (full size on the top cards), a triage card's shelf and log (`TriageShelf`), outlined run tags that take the row's text color
on a selected or hovered row, one selection of areas over every panel (`dashboard/src/saturation/areaSelection.tsx`), and
the files list beside the whole bottom panel. From 2026-12-24, on his asks, also to be looked at: the bottom panel's stacks in
fix-status colors (its red "found over five times" and Codex tint went with that; the live cards keep both), the severity colors, and
the hover card on table rows. Each scour pass records its `model` from that day. Older passes name only `claude` or `codex`.

**1. Claude account switching in the Agents prefs tab (kouhai t-1425 #agents-tab-accounts).** Mike, 2026-12-23: "also can we
have the agents prefs tab support switching between different claude accounts". A leaning, not approved by Mike:

- One account per scope (all repos, or one repository's own over it) at the top of the tab, not one per stage. Its default
  is the account the run was started under. Order: `--account`, the repository's, the machine's, the starting environment.
- Read at each job, so a live drain takes a change at its next job. Local jobs only: a fleet node uses its own sign-in.
- Leases and badges show the account a job used: they record `configDir()` of the process now (`src/account.mjs`, from
  `ledger.mjs`, `scourSession.mjs`, and `scourGuideRun.mjs`).
- The choices are the `~/.claude*` directories holding a real account (`~/.claude`, `-msb`, `-pw`, `-pwe`; `.claude-empty-*`
  are not), labeled by `accountLabelFor`.
- Where it is read: `localScourConfigOf` (`src/saturate.mjs`), `startingAccountOf` (`src/config.mjs`), `localCfg`
  (`src/jobs.mjs`), and `line()` (`src/agent/claude.mjs`). Where it is set: `src/agentTable.mjs`, `src/agentsCommand.mjs`,
  `agentsArgsOf` (`dashboard/server/plugin.ts`), and `dashboard/src/audits/AgentsTab.tsx`.
- It overlaps "Account quota" above, and the P1 in `docs/TODO.md`, "A drain runs on the dashboard's Claude account, always": settle both together. It
  needs README "Agents" text, tests, and a dated line in `CLAUDE.md`'s Rules list.

**2. Asked of Mike, unanswered:** should skulkr push onto's `main` after each landing? The default is yes, and onto's `main`
is far ahead of its origin (`git -C ~/src/onto log --oneline @{u}..HEAD | wc -l`). `git: { push: false }` in onto's
`.skulkr/config.mjs` would hold it. No round has been started on onto; its areas are ranked, on Mike's "approved".

## Scour page fixes (2026-12-22): pushed, to be looked at

- Mike: "i see "not fixed" in shelf views a lot when that turns out not to be the right answer. that's too alarming of a
  state to use as a proxy for "not loaded yet"". A fix waiting for its run's one verify now reads `checking`
  (`git log --grep='reads checking'`), seen right on weasel's live runs.
- Mike: "triage hero readout shows irrelevant stats. it should have its own set and not borrow them from another stage". A
  live triage job shows `questions` and `queued` from its lease, and no delve chart (`d39e8ba`). Nobody has seen it on a
  live job yet.
- keiei refuses to sync weasel (403, `repo:orochi235/weasel` not allowed there), so `onto do` fails when it picks keiei
  while still exiting 0 through a pipe. Name another node, and read the log. It stays refused: Mike,
  2026-12-22, "no to weasel on keiei. it's a cheap old macbook with no cooling fan".
- From 2026-12-21, still to look at once on the Scour page: the triage teal, the violet questions, the three run blues, and
  the lifetime-fixed pill. Playwright's shared Chrome hangs on the dashboard; a headless Chromium launched from
  weasel's `playwright` loads it. The colors' reference page is https://claude.ai/artifact/JTAsepPp7wSpjKBGuuN6Ny.

## Onboarding: a file beside a folder of its name (2026-12-21)

Mike, word for word (2026-12-21, afternoon): "in blits, it looks like core.fling has a fling dir and also a fling.ts that
should probably be inside the fling dir. we should look for/avoid/fix this pattern everywhere during onboarding".

Not started. The pattern is `x.ts` beside `x/` in the same directory. blits has four (`src/fling.ts`, `src/gpu.ts`,
`src/testing.ts`, and `src/types.ts`, each beside its folder); find them by comparing `git ls-files` stems against its
directories. What to build: `skills/skulkr-onboard/SKILL.md` looks for the pattern before it cuts areas; it keeps such a pair
in one area rather than splitting them; and it offers to move the file into its folder (as its `index.ts`, or a name
of its own, with importers updated), as a commit in the onboarded repo. Ask Mike before moving files in blits itself, since
that is a code change in another repository. Whether skulkr's partition should also join such a pair when it cuts areas
is open: check `src/partition*.mjs` for how it groups. The rule itself is now in Mike's `~/.claude/CLAUDE.md` "Coding
rules" (2026-12-21): a module and a folder of the same name never sit side by side.

Just finished (2026-12-21, on `main`, the whole suite passing on the fleet): pooled fix runs (`8675a16`, docs/scour.md
"Pooled fix runs"), and one verify for a fix run of several batches (`b9ee5a8`, "One verify a run").

## Agent slots (2026-12-20): slots and the triage stage built; Gemini waits on Mike

Mike, 2026-12-20: "weasel-c7 has been adding a new step to the fix pipeline where we double-check findings and determine
which are symptoms. i want to find a way to work this into the regular flow so it doesn't have to be explicitly run every
time"; then "just make it a separate new stage in the pipeline … tie it to specific models/prompts just like the other
steps"; picked a queue of its own over a step inside fix runs ("we can always consolidate them later"); "let's merge this
step with the question-answering step and call it triage" (the old batching step becomes **plan**: "ok"); "each stage
should have a slot where you specify an agent/harness … let's formally generalize that"; "gemini should be an option
too"; build slots first, then triage; executed natively ("native"). On fewer hand-offs between stages: "ideally we won't
have the situation we have now where there's so much manual interaction needed between stages. but let's not worry
about that just yet" — so the fix drain does not wait on triage (spec, "Fix does not wait").

- Specs: docs/superpowers/specs/2026-12-20-agent-slots-design.md and docs/superpowers/specs/2026-12-20-triage-stage-design.md,
  both approved ("go").
- Slots: plan docs/superpowers/plans/2026-12-20-agent-slots.md, built on `main` (Tasks 1-3, 5, and the final review's
  fixes); ledger with every ruling and the two deferred minors in `.superpowers/sdd/2026-12-20-agent-slots/progress.md`
  (git-ignored). Whole suite green on the fleet but for `scourTrain.test.ts`'s timing test, which passes alone.
- **Next: Task 4, Gemini.** Asked whether to fetch `@google/gemini-cli` with npx and sign it in to record one stream per
  kind on a throwaway prompt (never project code), Mike answered "ok" (2026-12-20). Fetch it, have Mike sign in
  (`! npx -y @google/gemini-cli` in the prompt), record the fixtures, and build Task 4 from the plan. Gemini's harness
  must also take the `read` kind, which the triage stage uses (Claude: reviewer tools without writes; Codex:
  `--sandbox read-only`).
- Triage: built and running (docs/scour.md "Triage"): 163 jobs on weasel, 37 on blits and 24 on windease by 2026-12-22, 5
  failed. Its open ends are in docs/TODO.md.
- Deferred minors (the ledger's `Final: minor` lines): `scour scan` rejects a bad `agents.scan` only after scanning;
  `agentFor`'s error names `agents.<stage>` even when the bad name came from `agent` or `saturate.matcher`.
- The weasel-c7 session was not reachable on 2026-12-20, so nobody has checked this against its work.

## Weasel's transport ledger collision (2026-12-19): rename the four clashes, then move and carry

Mike, 2026-12-19 22:3x, on the Delve queue: "while queuing delves, their state spazzes out in the queue: at one point
there are two copies … ui.components.transport was doing it". Cause: `ui.components.part10_2` was named
`ui.components.transport` on 2026-12-02 while `ui.components.Transport` (the `components/Transport/` partition area) was
an area too; on this case-insensitive disk both ids share one ledger directory, so every Transport delve since 12-05
used part10_2's ledger. Done: skulkr `2ff83c3` (ids differing only in case clash); the state ledger rolled back to pass
9 and its 23 files (tonight's passes 10–13, D44–D50 and their sightings of D39/D40 dropped; backup and reviews in
`/private/tmp/claude-501/s/804776346704/scratchpad/transport-backup`); both ids off the fix queue; weasel `5748f3436b`
names `ui.components.part10_2` → `ui.components.tooltip-zoom` (Mike chose it). Since then the state directory and
`.skulkr/scour/` each hold both `ui.components.tooltip-zoom` and `ui.components.transport` (seen 2026-12-22), and drains run again,
so steps 2 and 3 below look done: check that before doing either. The four names were not in `names.json` on 2026-12-22.

`scour rename --apply` refuses on four older clashes (a recut made the name another area's computed id). Mike, 2026-12-19,
"rename", then "yes" to these names:

    diagram-formats_1 diagram-formats.document
    gestures_1        gestures.grammar.routes
    labkit.loupe_2    labkit.loupe.source-lens
    plot.part1_1      plot.view

Next, from `~/src/weasel` with `--config .skulkr/config.mjs`:
1. `skulkr scour name --file <that list>`.
2. Put `{ "ui.components.transport": "ui.components.tooltip-zoom" }` in `.skulkr/scour/former-ids.json`, check
   `skulkr scour rename` lists the transport moves (state dir, `delve-…log`, fix-332/426/428 job dirs, landed
   `.skulkr/scour/ui.components.transport` → `…tooltip-zoom`), then `--apply` (it also freezes three default names,
   `ui.part1_1 → ui_1`, `ui.part2_1 → ui_4`, `ui.part2_2 → ui_5`: routine). While former-ids is edited and not applied,
   every weasel scour command refuses: apply or revert it, never leave it.
3. `skulkr scour carry ui.components.Transport`, so Transport gets its own ledger with the defects on its files.
4. skulkr fix: `scour name` on an area whose old name a clash set aside records no former id, so step 2's hand edit was
   needed; make `nameCommand` record it (src/scourNames.mjs), with a test.

## Fleet waste guards (2026-12-19): shipped

Mike: "i want a systemic fix to this. so whatever the fuck happened, e.g. another commit to main, doesn't cost 20
minutes of fleet time" and "we can't be dispatching fucking repeat fleet jobs over a single failed test, especially
without testing it on its own first". Shipped in skulkr `6ec90a8` and weasel `92e605967b` (README "Verify and repair"
verdict row). Open: weasel's `origin/main` lagging local `main` inflates the verify's `{base}` (GUI probe's `--changed`);
check with `git -C ~/src/weasel rev-list --count origin/main..main`. Not changed because a node may lack unpushed
commits to diff against.

## Recurring causes (2026-12-19): windease read whole, nothing filed

Mike, word for word (2026-12-19, about 00:10 EST), on "the skulkr step that groups new defects by cause and files one
structural fix for each recurring cause": "do the second"; then, on reading the rest, "ok, do windease" (about 00:30).
Built in 30caba1 (README "Recurring causes"). The number it moves: defects found on code that already holds a cause's
structural fix, which `skulkr causes --tenant windease` prints as CAME BACK.

- **Done:** all 5,031 windease defects read, $10.66 in all, about 3,060 of them under 108 causes, 64 recurring. Nine of
  those are fixed on windease's `main` and recorded with `--done`. 55 recur with no fix recorded.
- **The catch:** all but 24 of the defects were found on code from before 2026-12-16, and the structural fixes landed
  2026-12-15 to 12-18. So "not filed" does not mean still there, and nothing can have come back yet. `--file` would write
  55 to-dos, most about code that has since changed: do not run it as is.
- **Confirmed in today's code** (rows in `docs/defect-patterns.md`): who is shown, strip resize formulas, strategy lookup,
  the drag's kept hover. `page.ts` also still builds one inner layout input by hand. Raising a pane is half done: flow and
  desktop rows rank it (ba676553), other rows still reorder `childOrder`. The rest are unchecked.
- **Still producing:** `packer-contract-clauses-check-chosen-aspects`, 8 of the 24 late defects, 46 in all, every one about
  `src/test-utils/pack-contract.ts`, a test helper.
- **Filed:** the four confirmed causes are in windease's `TODO.md` ("Scour optimizations"), on his "ok" (2026-12-19).
- **Held, on the same "ok":** reading blits (about $10) and weasel (about $24), until their areas have delved the changed code.
- **Ruled:** `causes.every` stays 0, so no landing starts a read by itself (Mike, 2026-12-19: "off for now").
- **Offered, not answered:** "design for the states you already have" as a fifth shared rule in `~/.claude/CLAUDE.md`
  (weasel, blits, and windease have their own lists), and reading a sample of the `contract` defects, about 20% in each
  repository, to see what is behind them.

## Windease's scour questions (2026-12-18): three batches ruled

The number it moves: defects awaiting a ruling, from `cd ~/src/windease && node ~/src/skulkr/bin/skulkr.mjs scour rule
--config .skulkr/config.mjs`. The day's batches (69, 22, then 11) are recorded on windease's `main`, unpushed; a `fix`
ruling queues its area, and he has asked for no fix run.

- **Told him, no objection yet:** `meta` and `activity` become read-only types in 3.0.0 (store_3 D143, store_4 D112),
  following store_4 D95. dnd_1 D284 is ruled `fix` to finish dnd_1 D173: delete `copyPolicyData`.
- **Next:** the delve drain files more as it runs; rule those in a batch when he asks or the delves end.
- **Method:** windease's `docs/HANDOFF.md`, "Ruling scour defects".

## Dismissed defects found again (2026-12-18): shipped, to be checked

Mike, word for word: "there seems to be a bug in which nuts.grid-invariants keeps finding the same bug in each pass but
not registering it as a repeat", then "yes" to both parts of the fix. It was registered (D10, 14 sightings); it had been
dismissed, and reviewers are never told. Now a dismissed defect sighted again leaves every estimate, and reviewers are
told its ruling (docs/scour.md "Dismissed and found again"). On windease that put nine stopped areas back under their
gates and moved the going rate from $0.0903 to $0.0913.

- **Next:** once delves started after 13:45 EST have run, count their repeats: the TODO entry "Check that reviewers told
  of dismissed defects repeat them less" says how it closes. Their prompts hold "Ruled not a defect": seen in
  windease's live `react.container` delve, started 14:41 EST.

## Local-model scan (2026-12-17): merged; the benchmark is held at Mike's word

Mike pasted a handoff titled "add a local-model pass to skulkr" (2026-12-17). Its goal, word for word: "Add a local LLM as
a cheap first pass that generates bug candidates. Claude Code then tries to disprove each one. The local model
supplements the existing flow and doesn't replace it." He then said "yes" to the approach, "ok" to the design, and
"native" to how to build it. While it was being built: "teitou is running the local model. i also bought a $20/month
gemini subscription so we can try that out too" (2026-12-17, about 22:05).

- **Where:** on `main`; the plan is `docs/superpowers/plans/2026-12-17-local-model-scan.md`, done but for Task 7, steps 2 to 5.
- **Task 7 step 1 is done** (2026-12-18): the 35 uncertain defects checked, 28 of them real at `24267f500e`; the `--key`
  list and the evidence are in `docs/scour.md`, "The benchmark's key". Steps 2 to 5 wait on the server.
- **Held at Mike's word (2026-12-18, ~11:45):** the loaded model stomped on his blits benchmark on teitou
  (`blits-clock-list-ab`), so he stopped the server and wants the benchmark out of the way first. Load nothing there until
  he says. The server was proven from here before that: `qwen4-35b-a3b-mlx` (6-bit, 46 GB) at 65,536 context and one
  request at a time, with `loaded_context_length` in `/api/v0/models`. It left teitou 7% free memory, so a 4-bit version was
  suggested; he has not picked. Then one pass first (`--passes 1`), with no fleet job on teitou, and unload after.
- **Next, once he says the benchmark is done and names the model** (kouhai t-1336 #run-local-scan-pass): `SKULKR_BASE_URL=http://teitou:1234/v1
  SKULKR_MODEL=<id> skulkr scour scan quantity.units --tenant weasel --at 24267f500e --passes 1`. The `lms load` and
  `lms server start` flags: `--context-length 65536 --parallel 1`, and `--bind 0.0.0.0 --port 1234`.
- **Keep fleet jobs off teitou** too while his benchmark is pending: pin with `onto do --node studio`.
- **Claude's judging** (`--score --verify --prove`) also needs his go for up to $14, which he has not given.
- **The number it moves:** Claude's dollars per confirmed lead, against about 7¢ for a Codex pass on weasel (2026-12-06).
  `skulkr scour scan`'s report prints it. Whether it finds defects Codex and Claude miss counts too.
- **Stop after the benchmark** and show him the numbers. Filing confirmed leads in a ledger is a separate decision.
- **Then Gemini** (kouhai t-1333 #try-gemini-reviews): nothing is designed, and no `gemini` CLI is installed here. Check first
  whether his subscription covers scripted use.
