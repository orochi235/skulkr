# Handoff

For the next session in skulkr: what is in flight and what waits on Mike. Open work lives in `docs/TODO.md`; this
file only points at it. Check each claim against the tree, and cut a section once nothing in it is live.

## State

On `main`; unpushed commits: `git log --oneline @{u}..HEAD`. **First, from `~/src/weasel`: `skulkr scour guide ls
--tenant weasel`**, every guided run not in `main`, its state and holder, a dead holder flagged. Live jobs: `pgrep -fl "skulkr.mjs scour"`.
Commit each verified change on `main` without asking (Mike, 2026-11-27). Other sessions (skulkr-ba, skulkr-af) work
in this checkout: stage by file, never a directory.

## Next (2026-12-06, session 01SfWvng)

- **Mike (2026-12-06 ~00:05): "start on the todos we added, starting with the priority slider".** The slider is done
  (`4fc5ec3`, verified on the live dashboard). Guided-run tracking is built (`scour guide ls`, the Landing panel's
  "Guided runs"). **Next: live-card liveness**, TODO P1 "A live card shows
  no sign of life" (kouhai t-971): reuse `freshnessOf` and `Activity` (`dashboard/src/saturation/LandingPanel.tsx`) on
  `LiveRun` (`RunRow.tsx`), whose ledger has `running.log` (timestamped lines; `timedLines` already reads them). Then
  the rest of that day's TODO entries (kouhai t-979).
- **The eval harness** (kouhai t-978, Mike: "yes" to running it, then "spawn a new tab for the eval harness") is
  session skulkr-cd's, in worktree `.worktrees/review-trial`. Fleet runs of it still need Mike's go, naming the nodes.
- **The dashboard can't be typechecked or tested on the fleet**: nodes build it against published weasel 2.0.0, not
  the alpo-linked checkout (46 errors, none in this session's files), the gap onto's TODO P1 "A job does not carry the
  libraries its repository reads through alpo" names. Run its test files here one at a time.
- **Rulings form**, https://claude.ai/artifact/LPoD5q9KPHGmNDNksDoVAd. Ingest with `db_list` collection `answers` and
  `skulkr scour rule` (skill `skills/skulkr-rule`), then delete each recorded question's card from the page's `Q` array
  and its `answers/<id>` document (Mike: "delete the ones i've disposed of"); cards keep their q-numbers. Open: q01
  (partial note), q05 (the pickBest answer is on its card, my pick b), and the rest unanswered.
- **New scour questions keep arriving** from live codex delves. To find untriaged ones: each `scour ls --tenant
  weasel --json` ledger's `fix.ask`, minus the form's refs (the page's `Q` array). Triage the way this session did:
  agents propose a ruling per defect (fix with direction, dismiss, filed with a weasel TODO entry, or ask), then
  record them serially; asks go on the form.

## Parallel (2026-12-06 ~23:30, session skulkr-ba): guided fixes 230–239; left-out landing bug fixed; renames built, unmerged

Mike (~22:00): "let's do some guided fix rounds", then (on the queue's top) "the top 4 in the queue to start next
look like they're in ui.components". The number moved: open defects on `skulkr scour queue ls --tenant weasel` (run
from `~/src/weasel`). Each round: `scour guide <area>` opens it on the plan's batch (skulkr-a8 asked: no hand-picked
`--defects` lists), fixer subagents one at a time per worktree from a brief made by `sed` over
`fixer.md`'s template (session scratchpad, regenerable: worktree, branch, defects file, ids, onto task name), then
`scour guide <area> --land --tenant weasel` in the background and the next area opened while it lands.

### Next, word for word

- **229 `svg.part2_2` is now mine (skulkr-ba; Mike: "take it over"), re-landing.** `scour fix svg.part2_2 --land
  --tenant weasel` from `~/src/weasel`, log `/private/tmp/claude-501/s/078060361235/scratchpad/land229.log`. Branch
  `scour229-svg.part2_2-b1` at `5d47c915d3`: the old tip `623cc98acf` plus `bf783bd9c6` (patterns.ts
  `getOwn`/`setOwn`) and `5d47c915d3` (the two `fromKit.trim` failures, bisected to D32's `fdd8207c80`: kitLeaf now
  hands `strokeTrimOnPath` the stroke's unscaled trim). A first try with `main` merged in failed the guided verify; skulkr now replays only a merged branch's own commits. skulkr-af restarted 233,
  234, 237 and 239's landings on skulkr `191865a` under this session's id; don't relaunch them. The second try was refused
  as "no unlanded fix branch" by the first try's stale failed verify (skulkr now ignores a verdict for an older tip); I deleted batch 1's `verify` from
  `~/.local/state/weasel-skulkr/scour/fix-229/record.json` (backup `/private/tmp/claude-501/s/078060361235/scratchpad/record-229.bak.json`)
  and relaunched at 2026-12-06 ~00:05, detached (`nohup`), appending to `land229.log`. Once landed, verify the branch is in `main` and the record's
  `landing` names no `left out`.
- **237 `part4_3` re-landing** (`scour guide ui.components.part4_3 --land`, log `land237.log` in this session's
  scratchpad): its verify failed 2 PropertyField stop tests left stale by its own D6 (`74144aae52`, marks placed from
  `--wzl-range-start`); expectations updated at `6f8d70396c`. Still retag D20 after it lands (below).
- **Watch the landings, then verify each branch is in `main`** (`git -C ~/src/weasel merge-base --is-ancestor
  <branch> main`, or the batch's `Merge branch '<branch>'` in `git log main`) before trusting a `fixed` record:
  these started before the left-out fix below, so they run the old code. 232 text.measure, 235 Keycaps.diagram,
  236 ItemList and 238 part5_1 landed at weasel `2dbcd16982` (branches gone). 233 stroke.trim was left out ("not
  repairable this round"); its branch `scour233-stroke_4-b1` stays and lands again. 239 TokenPanel.scale and 237
  part4_3 were waiting for the merge lock; their branches are not in `main` yet. Logs: `land<N>.log` in the session scratchpad
  `/private/tmp/claude-501/s/391373678709/scratchpad/`. 230 + 231 landed at weasel `c9b45def2f`, verified.
- **234 Timeline.view: landing** (Mike ~23:40: "ok on the first two": keep `TimeRuler`'s `onSeek` optional), log
  `land234.log`.
- **After 237 lands, retag its D20 changeset `breaking`** (Mike ~23:40, same answer):
  `.changeset/inline-range-no-default-value.md` on weasel `main`: `'@weasel-js/ui': major`, `<!-- entry: breaking -->`,
  and a body showing the migration (pass `value` and drop `defaultValue`), per weasel `docs/releasing.md` "Writing a
  changeset"; `npm run check:changesets` must pass. Commit on weasel `main`.
- **Asked Mike, unanswered:** clear `plot.part1_2`'s name before the rename migration. Guided runs 160 and 211 had
  landed inside runs 162's and 207's landings; their state records now say so (Mike: "yes"), and skulkr `9262b32`
  writes that for carried runs from now on.
- **Scour renames** (Mike: "can we make the renames permanent?", then "yes", incl. bare partition areas): built on
  skulkr branch `scour-renames` (`.worktrees/scour-renames`, `8406476..eccd312`), unmerged. Merging makes every
  scour command but `name`/`rename` refuse until `skulkr scour rename --apply` runs, so merge and apply together
  when no guided run, landing, held ledger or drain is open (229 included). Dry run: `scour rename`. Registry `d-`
  ids stay stable via `firstArea`.

## Open with Mike

Unanswered; each changes what gets built or ruled.

- **Priority 1 and pin**: built (`4fc5ec3`) with priority 1 keeping pin's every-round pick, my default; confirm or say
  "sort only". Weasel's eight former pins (`cursor`, `history`, `registry`, `renderer.cache`, `routing.*`) are now
  priority 1, so they also head `scour run` and the fix queue, which pins never did. Lower them if that's unwanted.
- **font_3 D8**: weasel landing 213's capstone repair removed the fix (`warnNoFallbackOnce`) while the record says
  fixed. Dismiss it, or reopen it with the warning restored and no double warning? Decides whether `font_3` returns
  to the fix queue.
- **Calls made for him, never confirmed**: batch packing (`0f3df84`) fills fix batches to the cap with unrelated
  groups; `heroCountsOf` counts "won't fix" as both `not a defect` and `filed`; weasel `hud_1` D1's `HudHitPayload`
  names a widget per gesture kind; `prefs_1` D6 leaves out a CSS name two paths share, and D12 names a selector outside
  `at`. Each is one revert or ruling if he reads it differently.
- **Codex reports on `off`-tier ledgers**: ten took one before the tier check existed, and `apps.site.demos.part4_2`
  still holds one unfolded. Remove them or leave them (stats only)?
- **Model and effort evals** (kouhai t-978): `scripts/reviewTrial.mjs` is built (`--help`). The smoke run stopped after
  one pass (opus medium, apps.draw.src.part2_4, $1.48, 3.2 min) because that job wrote only five-minute cache, the
  sign of metered usage; raw pass in `~/.local/state/weasel-skulkr/trials/review-smoke-2026-12-06.jsonl`. Waits on
  Mike: whether usage is metered right now, then the rest of the smoke run, then fleet nodes for the full matrix.
  Unmatched findings still need adjudicating (no judge pass yet).
- **Weasel branch `guided-fixes-1`**: 7 unmerged commits from the parked `apps.forge` round, superseded (the registry
  marks its D1–D9 fixed). Delete it?
