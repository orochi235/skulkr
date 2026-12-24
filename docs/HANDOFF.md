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

## Account quota (2026-12-23): merged to `main`; what follows the merge is left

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
- **Done:** all seven tasks but the merge, at `860e1ef5` with `main` merged in (2026-12-24). The whole suite and the typecheck
  pass on the fleet. A fresh reviewer found six faults (three critical: a five-minute-cache fix read as overage, a stopped run
  refusing unheld jobs, an endless relaunch with quota off); each has a test that failed first.
- **Checked for real on MSB:** a Haiku job recorded 79% weekly beside the status line's 78%, and a delve under `--week 1` held,
  started nothing, and ended on `scour halt`. MSB reports no 5-hour window, so that figure waits for a job on PW.
- **Merged** to local `main` 2026-12-24, 2:51pm, on Mike's "yes"; not pushed. `skulkr quota` from `main` shows PW held at its 5-hour limit.
- **Trap: processes started before 2:51pm run the old code, with no hold, on PW** (`ps`, then `CLAUDE_CONFIG_DIR` in `ps eww`): onto's
  drains and three Claude delves, which `scour pause` holds (delve and fix, since 1:36pm), and weasel's fix and triage drains, with
  `scour fix text.layout` (run 1690) out since 2:47pm while PW stood at 96%. Jobs the drains start from now on load the new code. Do not
  clear onto's pause while its old delves live, and ask Mike before stopping or restarting any drain.
- **Next:** after PW's reset at 3:30pm, one Haiku `match` job on PW in a scratch `SKULKR_QUOTA` proves the 5-hour figure.
- **Threshold to ask about:** onto's memory note `no-metered-usage` (PW account) has Mike at 11:02pm on 2026-12-23 saying "change the cap to
  95%" for onto's fix runs; skulkr's default is 80 for both windows (`skulkr quota limit PW --5h 95 --week 95` would set it).
- **Then:** onto's `watch-delves.sh` was not running on 2026-12-24, so there is nothing to stop; update that memory note to say quota landed;
  give Mike the ledger's `Ruling:` lines; and remove the worktree, its branch, and this section.
- `skulkr init` in a scratch repository grants it in the real `~/.codex/config.toml` and its chezmoi source: write the config by
  hand there instead.
- Playwright's browser tool hung on this machine under load. A script on weasel's `playwright` with its headless shell took every
  view in under two minutes, against `npx vite --port <free>` in the worktree's `dashboard/` with `SKULKR_QUOTA` at a seeded directory.
- The dashboard's bar shows percentages alone. Mike asked for the time to the 5-hour reset (`34% 3h2m`) in Claude Code's status line,
  and was asked, without an answer yet, whether the dashboard should have it too.
- A missing limit is left out along with its separator, in Mike's words "omitted entirely, as is the separator".
- PW has overage allowed (`overageStatus: allowed`), so passing a limit there bills. Never try to produce overage.

## Dashboard asks (2026-12-23): two not started

Find what shipped with `git log --grep='^scour page' --since=2026-12-23`. Mike has not said yet whether the look is right:
small priority icons before area names (full size on the top cards), a triage card's shelf and log (`TriageShelf`), outlined run tags that take the row's text color
on a selected or hovered row, one selection of areas over every panel (`dashboard/src/saturation/areaSelection.tsx`), and
the files list beside the whole bottom panel. From 2026-12-24, on his asks, also to be looked at: the bottom panel's stacks in
fix-status colors (its red "found over five times" and Codex tint went with that; the live cards keep both), the severity colors, and
the hover card on table rows. On 2026-12-24 he asked why every `text.layout` tile there is gray: its open defects are all `waiting`
(gray) or `to fix` (darker gray), and its landed ones fold into gray slabs. He was offered real colors for the two open
statuses, and his "yes" (2:50pm) was read as covering that as well as the merge. Not started: proposed `to fix` a full `#d63aaf`, whose pale is already
`symptom`, and `waiting` a muted `--sk-triage` teal, as the header's untriaged count (`FixShelf.module.css`; fix its comments, and look in both themes). **Select unscoured** (beside the area filter, `unscouredOf`), his ask that day, is on `main`. Each scour pass records its `model` from that day. Older passes name only `claude` or `codex`.

**0. Kloc badge, not started.** Mike, 2026-12-24: "also i want to add kloc count per area as a badge next to the saturation badge in the bottom
panel's title". The saturation badge is `SaturationTag`, passed as `tag` to `LedgerDetail` and `UnscouredArea` in `SaturationPage.tsx`; `klocText` and
`sizeOf` (`format.ts`) give a ledger's kloc, and `state.areaCode` an unscoured area's lines.

**1. Claude account switching in the Agents prefs tab (kouhai t-1425 #agents-tab-accounts).** Mike, 2026-12-23: "also can we
have the agents prefs tab support switching between different claude accounts". Approved 2026-12-24 ("ok to all"), to be built
after the quota branch, which changes how a job gets its account:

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

**2. Zoom and pan on the map (kouhai t-1444 #zoom-pan-map-toggle).** Mike, 2026-12-24: "also i want to be able to toggle a mode where i
can zoom and pan the map. finish the other stuff first". So it comes after item 1. No design yet. The Scour page's map is
`dashboard/src/saturation/SaturationMap.tsx`, and the header's loupe toggle (`LoupeButton`, `map.loupe` pref) is the nearest thing to copy.

Onto's landings do not push: `git: { push: false }` is in its `.skulkr/config.mjs`, confirmed by Mike 2026-12-24. No round has been
started on onto; its areas are ranked, on Mike's "approved".

## Scour page fixes (2026-12-22): pushed, to be looked at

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

## Agent slots (2026-12-20): Gemini waits on the maintainer

- Spec: docs/superpowers/specs/2026-12-20-agent-slots-design.md, approved ("go").
- Plan: docs/superpowers/plans/2026-12-20-agent-slots.md, on `main` but for Task 4, executed natively ("native"); ledger with
  every ruling in `.superpowers/sdd/2026-12-20-agent-slots/progress.md` (git-ignored).
- **Next: Task 4, Gemini.** Asked whether to fetch `@google/gemini-cli` with npx and sign it in to record one stream per
  kind on a throwaway prompt (never project code), Mike answered "ok" (2026-12-20). Fetch it, have Mike sign in
  (`! npx -y @google/gemini-cli` in the prompt), record the fixtures, and build Task 4 from the plan. Gemini's harness
  must also take the `read` kind, which the triage stage uses (Claude: reviewer tools without writes; Codex:
  `--sandbox read-only`).
- The weasel-c7 session was not reachable on 2026-12-20, so nobody has checked the triage stage against its work.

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

## Recurring causes (2026-12-19): windease read whole

Mike, word for word (2026-12-19, about 00:10 EST), on "the skulkr step that groups new defects by cause and files one
structural fix for each recurring cause": "do the second"; then, on reading the rest, "ok, do windease" (about 00:30).
Built in 30caba1 (README "Recurring causes"). The number it moves: defects found on code that already holds a cause's
structural fix, which `skulkr causes --tenant windease` prints as CAME BACK.

- **Done:** all 5,031 windease defects read, $10.66 in all, about 3,060 of them under 108 causes, 64 recurring. Nine of
  those are fixed on windease's `main` and recorded with `--done`. 55 recur with no fix recorded.
- **The catch:** all but 24 of the defects were found on code from before 2026-12-16, and the structural fixes landed
  2026-12-15 to 12-18. So "not filed" does not mean still there, and nothing can have come back yet. `--file` would write
  55 to-dos, most about code that has since changed: do not run it as is.
- **Confirmed in the code and still open** (row in `docs/defect-patterns.md`): the drag's kept hover, filed in windease's
  `docs/TODO.md` ("Scour causes"). `page.ts` also still builds one inner layout input by hand. Raising a pane is half done:
  flow and desktop rows rank it (ba676553), other rows still reorder `childOrder`. The rest are unchecked.
- **Still producing:** `packer-contract-clauses-check-chosen-aspects`, 8 of the 24 late defects, 46 in all, every one about
  `src/test-utils/pack-contract.ts`, a test helper.
- **Held (2026-12-19):** reading blits (about $10) and weasel (about $24), until their areas have delved the changed code.
- **Ruled:** `causes.every` stays 0, so no landing starts a read by itself (Mike, 2026-12-19: "off for now").
- **Offered, not answered:** "design for the states you already have" as a fifth shared rule in `~/.claude/CLAUDE.md`
  (weasel, blits, and windease have their own lists), and reading a sample of the `contract` defects, about 20% in each
  repository, to see what is behind them.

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
