# Scour, in stages

**Status: designed 2026-11-25, part built.** Built: the `scour/` paths, `delve` and `fold` as separate commands, the
triage fields, the Scour page's tree, triage and fix up to verified branches (`skulkr scour fix`, 2026-11-26), and fix runs landing their
branches through the rounds' landing (2026-11-27), and rulings by hand (`skulkr scour rule`, 2026-11-28; "Rulings"
below), and close, the registry closing defects from committed fix records and rulings (2026-11-28). Unbuilt: ask's
agent, then the page's "needs you" list, and compare. The README's "Scour" section is how to use what is built; the
table under "Stages" says which parts exist.

It is for whoever builds the stages, and for deciding what each one owes the next. It answers how an area goes from
"never reviewed hard" to "its defects fixed and the estimate checked".

## Why stages

A round reviews an area twice and estimates what is left. Saturation reviews one area, at `main`'s tip as each delve starts, until
further reviews stop finding new defects. That gives a near-complete list of what the area holds, and a total to test
the rounds' estimates against. Today the whole thing is one command, and its defects stop at the ledger: nothing
checks them against the current code, and nothing fixes them.

Separate stages let each step run where and when it is cheapest:

- delves run overnight on this machine as the account that started them, as a session's subagents, or on the fleet with `--fleet` (2026-11-26);
- folding can be retried on its own after the matcher fails;
- fixing can work through the fix plan in batches of its own size.

Each stage reads only what the stage before it wrote, so any stage can be rerun alone.

## The flow

```
pick → [delve → fold → judge]* → land → triage → plan → fix (→ verify → batch → merge) → close
                                          ↘ ask (a person)
                                   compare (any time after land)
```

Delve, fold and judge loop until the stop rule holds. Everything after `land` works from committed data in the
project's `.skulkr/`, never from one machine's state directory.

One gate stands apart from `saturate.stopGates`: once a delve has found a single defect `saturate.stopSeen` times (5),
it pauses, even before `minPasses`, for a spot fix of that defect alone, so it stops filling later passes (Mike,
2026-11-30). Set it to 0 to turn the gate off. An area with `saturate.spotWhole` (3) open defects or more is queued to
fix whole instead, at the head of the fix queue, as one whose spot fix failed is (2026-12-04): over 281 fix batches, a
one-defect batch cost $0.68 per fixed defect, two $0.47, three $0.29, so a run's fixed cost outweighs a spot fix's
saving from three open. A held area whose spot defect settles with that many still open stays queued whole, its hold
let go. `spotWhole: 0` keeps every pause a spot fix. A delve that stops by any other gate with defects still open
queues its area at the fix queue's end, below the cut, unless it is queued already (Mike, 2026-12-04).

### Fixed in the code reviewed

A defect whose fix run has landed, in code a pass reviews that holds that landing, cannot be seen there again. The
matcher gets such defects in a list apart, told never to sight one: a finding that reads like one is a new defect, its
`recurs` naming the fixed one, and a sighting the matcher makes of one anyway turns into that new defect
(`src/scourFixedHere.mjs`, `matchOf`). Before this (Mike, 2026-12-15), windease's focus D21, fixed by run 16 at its
third pass, took ten later findings in as sightings, on related but different bugs in `announcer.ts`: none opened, no
fixer saw them, Chao2 read them as recaptures, and the `stopSeen` gate kept pausing focus for a spot fix of a defect
already closed. `skulkr scour unsight [areas…] [--dry]` takes the sightings made that way out of the counts, each kept on
its defect's `late`, set-aside ledgers too. A sighting on code without the fix (a pass before the landing) still
counts. A defect ruled `fixed --in <sha>` (a hand fix, or any fix that reached `main` by another path) is fixed in the
code a pass reviews where that commit holds the sha, as a landed fix run's is (Mike, 2026-12-15).

A fixer handed a defect with a `recurs` gets the fixed ones before it too, oldest first (`recurredIn`), and its brief
has it fix the rule they share rather than add another case; a guided session, which reads no brief, gets that section
at the head of its defects file (`guidedRuleOf`).

### Dismissed and found again

A pass reviews blind, so a defect ruled `dismiss` whose code still looks wrong is reported pass after pass: windease's
nuts.grid-invariants D10 took 14 sightings, and six of one delve's nine passes found nothing but it and another dismissed
one (2026-12-18). Once a pass sights a dismissed defect after its ruling, the defect is noted (`src/scourNoted.mjs`), and
two things follow:

- **Its area's reviewers are told** its claim and the ruling's reason, to report it only if the reason is wrong for the
  code as it stands. One reported even so is still matched to it, and the pass's log line says so (`D10 again though
  ruled not a defect`), since the ruling may no longer hold.
- **The estimates leave it out whole**: Chao2, Chapman, the next-new chance, the `stopSeen` gate, and every price. Its
  repeats read as recaptures, which made the next-new chance too low and stopped delves early; and with reviewers
  told to skip it, its earlier sightings alone would keep it a singleton and swell the unseen count.

A dismissed defect no pass has found again counts as before. A later ruling other than `dismiss` ends the note. It is read
from the rulings each time, never written in the ledger, and the defect keeps its sightings and its place on the page.

### Following `main`

Scour runs over a live code base (Mike, 2026-12-15: "this is supposed to be running over a live code base and
accounting for drift in whatever way it can"). Each delve first moves its area's ledger to `main`'s tip (`moveToMain`,
`src/scourMove.mjs`), the `main` branch, not the checkout's `HEAD`, recording the move in the ledger's `drifts` with
`kept`, the share of the area's lines at the tip unchanged since the commit its passes last read. The move takes the
area's files as the partition cuts it at the tip, a landed fix run's move too, so a file the area gains is reviewed
and its lines count as added (`gained`), and one it loses drops out, its lines counted as deleted (`lost`). A drift discards no
pass: Chao2 counts every pass, as after any move. Toward the stop rule's pass limits (`minPasses`, `max`), each pass
counts as the share of the code it read still standing, the product of every later drift's `kept`, and the sum rounds
down; inherited passes are weighed by every drift of the receiver's own, and a split's part or carry's receiver
weighs them when it is made by what of its files still stands since the donor's passes read them (`carried.kept`),
where it used to count none of them on any change; only a fix run of the donor landed in between restarts them. A landed fix run's or spot fix's move still
restarts those limits outright ("Landing", "Spot fixes"). Before this, a ledger resumed at the commit it froze at
until a fix run or spot fix moved it, so a hand fix, another area's fix, or any other change never reached its
passes: of weasel's `fixed --in` rulings whose first sighting could be placed, 40 of 168 were found on code from
before a fix `main` already held.

### Spot fixes

**By hand for weasel since 2026-11-30** (`saturate.spotFix: 'hand'`): Mike chose hand-fixed batches of 12 (below, "Spot fix rounds")
over spot fix runs, which cost $0.72 and 48 wall minutes per fixed defect against a
whole-area fix's $0.34 and 6. The delve still pauses at `stopSeen`, and its area goes on the fix queue, drawn with the
spot icon, and History draws it on the delve that paused, read from its stop reason (`spotDefect`, 2026-12-04). A spot defect holds back only the delve: the drain fixes an area above the cut whole, its spot defect
among the rest, and lets its hold go (2026-12-01). Below the cut, the `fixed` ruling of the hand fix settles it as
below, taking it off the queue and heading the delve queue. The pause records a hold, the area and its defect, in `<state>/scour/fix-holds.json`, and
only a held area leaves the queue when its defect settles: one already queued to fix whole (`fix add`, a fix bump)
keeps its place, its delve unbumped, since its other defects still wait for a fix (2026-12-01, after a ruling's settle
took 47 areas queued whole off the queue). `stopSeen: 0` turns off the pause and the icon too.

Built 2026-11-30 (`src/scourSpot.mjs`). A paused delve ends like any other, so its lane takes the next queued area,
and starts `skulkr scour fix <area> --defects <id> --spot` as its own process, logging to `<state>/scour/spot-<area>.log`.
It counts against a fix drain's `--lanes` like a run started by hand, and holds the ledger, so no delve takes the area
while it runs. After its landing:

| The spot fix | The ledger | The area |
|---|---|---|
| fixed, and its branch reached `main` | `reviewAt`: `main`'s tip; a `spotFixes` entry | can delve again, from its place in the delve queue |
| ruled `not a defect` or `duplicate` | a `spotFixes` entry | can delve again, from its place in the delve queue |
| anything else, or the run failed | unchanged | queued whole at the head of the fix queue |

Nothing starts that delve on its own: the fix drain used to resume it, and stopped at Mike's call (2026-11-30), since a
hand fix's ruling settling a spot set off delves nobody asked for. Nor is the area bumped to the delve queue's head any
more (Mike, 2026-12-10): with nobody starting those delves, the bumps piled up there.

The fix queue's drain starts the same spot fix for a queued area whose most-seen defect has been found `stopSeen` times
since any spot fix of it (`spotDefectOf`), and a whole-area fix otherwise. A spot fix that fails records its defect in
the ledger's `spotTried`, so the area's next turn in the queue fixes it whole rather than trying the spot fix again.

A `spotFixes` entry records the defect, its run, its verdict, and `after`, the last pass before the fix: the gate counts
that defect's sightings from later passes only (`mostSeenOf`). `reviewAt` is the commit the delve's passes review from
then on; `commit` stays the ledger's identity, which the registry, rulings and fix records key it by (`area@commit`),
and where it lands. A resumed ledger holds passes over two commits, which differ by the fix and whatever else landed in
the area meanwhile; what that does to the estimate is unmeasured. Session mode's `scour next` stops on the gate but
starts no spot fix.

A ruling that closes the defect a delve paused for (`fixed`, `dismiss` or `filed`), or a fix run that already settled it
(`fixed` once the run landed, a landing backfilled as `main merged <sha> by hand` included, a verified `not a defect`
or `duplicate`), or a round's fixer that the registry records as fixing it, settles it as a spot fix with that verdict would, with `run` null: `scour rule` settles it at once, a fix drain at each check
(`settleRuledSpots`, 2026-11-30), and a delve as it stops, so it never pauses for one already closed (2026-12-04). A `fixed` ruling waits until the commit its `--in` names is in `main`. A `fix` ruling only directs a fixer, so the
run or registry that fixed its defect still settles it (2026-12-06). So a defect fixed by hand clears its area's delve the same way.

### Spot fix rounds

A project can fix the fix queue's defects by hand in spot fix rounds, a batch at a time (weasel's inline spot-fix experiment, 2026-11-30).
`saturate.handFixes: { branch, merges, per }` describes the batches: each on a branch `<branch>` (the first) or
`<branch>-<N>`, one commit per defect with a `Defect: <area> <id>` line, landed by a merge into `main` whose subject
matches `merges`, `per` fixes a batch. `src/handFixes.mjs` reads them from git: a batch's fixes are its `Defect:` lines
less a reverted commit's (git's `This reverts commit`, or a commit whose subject opens with `revert`, matched to the
latest fix touching the same files); its fixing time runs from its start to its last fix's author time (a landing's
rebase leaves that alone), its landing time from there to the merge. A branch's start is its reflog's creation entry,
lost when the branch is deleted, so each one seen is kept in `<state>/scour/hand-fixes.json`; weasel's batches 1–7 were
seeded there from the handoff's times. The times are wall-clock: idle stretches inside a batch (a usage limit, a load
spike) count. `saturate ls --json` and `skulkr map` carry them as `handFixes`. On the Scour page the newest batch is a
card in the top row while it fixes; while it lands, the Landing panel lists it first (`by hand`, its branch, `batch 16 ·
11/12 · 2h03m · landing`, a row per defect) and its head opens that card. The left column's pane lists each batch's times.

How a round is run (Mike, 2026-11-30):

- Only blocking defects count. A defect that needs a design call is skipped: filed in weasel's `docs/TODO.md` and
  ruled `filed`, or its area stays held.
- At most 12 fixes a batch; then land it and pass the baton to a fresh session.
- Before each fleet run, run `npx eslint`, `npx biome lint`, and `check:size` on the changed files. A red fleet run is
  the round's to fix; never hand the merge off.
- When ruling from `Defect:` trailers, leave out reverted commits.
- Run `npm ci` in a worktree under `nice -n 20` and `taskpolicy -b`.

### Guided fix runs

`skulkr scour drive <area>` makes the Claude Code or Codex session running it the fixer (a Codex session found as the nearest `codex` process above the command, `src/agentSession.mjs`) of a fix run, so a fix done by hand
shows on the Scour page and lands as a fix run's does (`src/scourGuide.mjs`, 2026-12-02). It claims run `fix-<N>` and,
as a fix run does, every batch the plan makes (Mike, 2026-12-06), or the batches `--batch k,…` names, or one batch of
the defects `--defects` names. Like a fix run, it takes the area off the fix queue (2026-12-09). It opens the first, making branch
`scour<N>-<area>-b<k>` in worktree `.worktrees/<prefix>-scour-guide<N>`, readied by the config's
`setup.worktree` shell line (weasel's links its workspaces). It holds the area for the
session's Claude Code process, as `scour next` does, so no delve or fix run starts on it meanwhile, and prints the
branch, the worktree and the defects file, `jobs/<area>~b<k>/scour.md` in the run's directory. The defects file opens with the fixer
brief's "Before reporting" checks, retitled "Before `--land`", its tests and whole-repo checks run on the fleet by a plain `onto do` after committing where the project has one (the onto runner, or the local runner's fleet checks), else in the session's worktree (Mike, 2026-12-06: a guided session runs on the machine driving the round). The branch starts where
a `scour fix` run would ("Stacking"): on the area's newest unlanded fix branch, else `main`'s tip, so landing it carries
the earlier fixes too; a dropped guided run's branch is never stacked on.

The session commits its fixes on that branch, each with a `Defect:` trailer: `Defect: D3, D7` as a fixer writes it, or
one `Defect: <area> D3` line per defect as a hand fix does. The Scour page reads the branch for each defect's stage,
`written` once a commit names it; nothing else signals. `scour drive <area> say "…"` adds a `skulkr: says:` line, the
live row's latest line, and its first defect id marks that defect `writing`. The live row reads `fixing`, as a fix run's does.
`scour drive <area> ask D3 "…"` leaves a defect of the batch as a question: where no commit names it, its verdict is
`question` with that text, waiting on a person, rather than `not fixed`, which only says no commit named it and puts it
back on the fix queue.

`scour drive <area> --next` records the batch the session finished and opens the next on branch
`scour<N>-<area>-b<k+1>` from its tip, in the same worktree, with its own defects file (`src/scourGuideBatch.mjs`).
Batches stack as a fix run's do, so the last branch holds every batch's fixes. It refuses a worktree with uncommitted
changes, and at the last batch.

`scour drive <area> --land` records the batch: `fixed` at the first commit naming each defect, `not fixed` for the
rest. A batch's cost (`src/guidedCost.mjs`, 2026-12-06) is its fixer's: the Claude Code subagent transcripts begun
since the batch opened that name its worktree more than any other, or subagent `--agent <id>`'s. A batch a Codex
session guided (its `fix.log` says so) costs what that thread spent from the batch's opening until it was recorded or
the thread opened another batch, read from the thread's rollout under `$CODEX_HOME/sessions` and priced by
`codex.prices` (`src/codexCost.mjs`, 2026-12-15: windease's and blits' 481 batches had all read $0). None found, it is
unknown (null), not free, and so is a run's or area's spend that no batch knows. The live row's spend adds the open batch's fixer so far. Batches the session never opened stay open defects. It lands the last branch as `scour fix --land` would, through gate, repairs and fast-forward, so the
registry closes what it fixed. First, before waiting for the merge lock, every batch's commits get the verify a fixer's
get (`src/scourGuideVerify.mjs`, 2026-12-06): on the 2026-12-05 landings, 8 of 11 red guided landings failed a check
the verify runs, each costing a capstone cycle of 10–25 minutes under the lock. A failing verify starts no landing and
runs no repair, the session being the fixer: the run stays open, its log path printed, for the session to fix and
`--land` again. Passing, the landing's first gate skips the preflight, as a verified fixer's does. A verify that never
ran (its tree's install failed, say) runs once more in a fresh job; one that still gives no verdict, or times out,
refuses the landing too, since the preflight does not run every check the verify does (fix 233's unexported type,
2026-12-06). An environmental verify (README "Verify and repair") counts as one that never ran: it runs once more, and a
second refuses the landing saying the verify was environmental, not that the commits fail it (fix 1693, 2026-12-24). A verify that passed at the branch's tip is not run again. A landing that does not land, red or unable to move `main`, or that lands `main` but leaves the run's own branch out, leaves the run open, so `scour drive <area>`
takes the branch back up and `--land` lands it again. A session that dies lets go of the area; the next
`scour drive <area>` from any session takes the open run back up. `skulkr scour halt <area>` drops it, its record marked
`dropped`, its branch kept and its defects open again.

`skulkr scour drive ls [--json]` lists every guided run still open, oldest first: its run, area, age, where its
defects stand (`5 closed, 8 fixed of 13`, the same tally of defect states History and the fix queue count), holder and state,
`fixing` or `landing` while a live session or `--land` holds the area, `not landed` or `left out` once a landing ended
without its branch (with the landing's report), `orphaned` when its holder died mid-fix, and `landed, unrecorded` when
`main` holds the branch though the record does not say so. Below them it lists area locks whose holder is dead. A
session picking up after a handoff runs it first; the Scour page shows the same rows.

When process inspection is unavailable, a Codex launcher can pass `CODEX_SESSION_PID` alongside
`CODEX_THREAD_ID`. Use the PID of the session or a lease owner that stays alive for the guided work.
Pass the same PID when opening the run, posting progress, and landing.

#### Managed Codex sessions

When onboarding a tenant for guided fixes, check that the session can write the project's Git metadata and
guided worktrees and the tenant's Skulkr state. If the sandbox requires approval, run the guided commit through
the Skulkr CLI. From any directory, give it the tenant and the changed file paths relative to the guided worktree:

```sh
node /path/to/skulkr/bin/skulkr.mjs scour drive commit my-area --tenant my-project --defects D1,D7 --message "Fix the drop order" src/drop.ts
```

The command commits the named files on the held drive's current branch and adds the defect trailers. A
verification repair can name a defect already fixed in an earlier batch of that drive. The
reusable Codex approval prefix is `["node", "/path/to/skulkr/bin/skulkr.mjs", "scour", "drive", "commit"]`.
Use the absolute path for the installed CLI and save the prefix on the first approval. Opening, advancing,
landing, and running fleet tests use their own commands and permissions.
For sessions authorized to manage the whole drive lifecycle, save the wider prefix ending in
`"scour", "drive"` during onboarding. The fleet test prefix is `["onto", "do", "--kind", "test"]`.

#### Guided groups

`skulkr scour drive <area> <area>…` opens a guided group (`src/scourGuideGroup.mjs`, Mike, 2026-12-07), a **hybrid drive** in shorthand when its areas are related small ones pooled to about 16 defects (Mike, 2026-12-09).
A drive is hybrid by default (Mike, 2026-12-14; `src/scourHybrid.mjs` picks, `src/scourGuidePick.mjs` reads the fix
queue for it). A small area is one under 13 open defects with a batch to fix; an area's family is its dotted id, a
recut's `_N` dropped, so `layout.grid_2` sits under `layout.grid` and `layout`. `scour drive <area>` on a small area
with no guided run open widens to a group: the area, then small siblings no run or live process holds and with no
unlanded fix branch, in name order, under the deepest family prefix whose group reaches 12 open, else under its whole
family, packed to about 16 open and at most 10 areas. With no sibling to pool it opens the area alone, as it does a big
area, and `--solo`, `--defects`, `--batch` or `--experiment` keep it alone. Bare `scour drive` opens the fix queue's
next: the deepest family of small areas reaching 12 open, packed the same way, else the queue's top area with a batch
that nothing holds, widened as a named one is; it refuses when no area qualifies. Widening or picking prints
`hybrid drive: <areas> (<n> open)` (`next drive:` for one area) before the usual output.
weasel's `scripts/audit/guided/hybrid.mjs --plan N` lists weasel's next groups with the same picker. A group is one session,
one worktree and one branch, `scour<N>-group-b1` from `main`'s tip, as one fix run `N` (2026-12-10): its one record's
`areas` holds each area's batch, and each area keeps its own defects file and hold, its lease naming `fix-<N>`, so
ledgers, the registry and the Scour page stay per area. A group opened before then has a run and record per area, each
naming the group in `group`; it is read as its lowest run's and lands the same way. Each area takes up to 32 of its planned defects in one batch;
`--defects`, `--batch` and `--next` don't apply. An area with an unlanded fix branch is refused: one shared branch
cannot stack on several. Defect ids repeat across areas, so a member counts only `Defect: <area> D3` lines, a bare
`Defect: D3` counting for none; each defects file opens by saying so. Opening prints each area's run, ids and defects
file, then the branch and worktree. `say` works on any member. `scour drive <member> --land` records every member's
verdicts, verifies the branch once at its tip (the others take that verify), and lands every member in one batch, the
branch merged once; it leads its own landing train or lands alone, never riding another's. A landing that does not land
leaves every member open, and `scour drive <member>` takes the whole group back up. `scour halt <member>` drops the whole
group. Each of these takes the run's number `N` in place of a member. `drive ls` lists the run once, `with <other
areas>`, and the landing commits its one record. Each member's cost is the session's, split by its share of the
defects the session closed (fixed, or dismissed as not a defect or a duplicate), or of those it held where it closed
none (`groupSharesOf`, 2026-12-10). The Scour page keeps finding and fixing apart (`src/defectCost.mjs`): an area's
finding is its passes, its fixing its part of each run's batches, each also per defect found and per defect the area's
own runs closed, by landing a fix or by their own dismissal (not an unlanded fix, nor a closing by a ruling, the
registry, a filing, a move or a carry); a run over several areas shows each area its part.

#### Pooled fix runs

`skulkr scour fix <area> <area>… [--dry] [--size N] [--ready]` is one unguided fix run over several areas
(`src/scourFixPool.mjs`, Mike, 2026-12-21: "we should use the same logic for batching regular and guided fixes"). Its
areas are the ones a guided drive would pool: the fix queue's drain widens the area it takes by `drivePickIn`, the
hybrid picker a drive uses, so a small area is fixed with its small siblings, and a big one, a spot fix, or one with no
sibling to pool alone. Each area gives what its own run would plan (`fixBatchesFor`), all in one batch of at most 32
defects, handed to one fixer in one file whose ids are `[<area> D3]`; the fixer leads its verdict lines with that form
and names each fix with one `Defect: <area> D3` trailer line per defect, as a guided group's session does, since ids
repeat across areas (`trailerDefectsOf` reads such a line as `<area> D3`). The run's record holds each area's batch on
the shared branch `scour<N>-group-b1`, with its own defects, verdicts, and share of the cost and minutes, split as a
guided group's is (`groupSharesOf`), and is marked `pooled`. The run lands through its first area, the others' lanes
landing in the same batch, each released and its ledger moved after the landing; `scour fix <any of them> --land`
lands a red one again whole. While its batch is out, each area's lease names the lead and every `<area> D3` in it
(`batches[].pool`), so the Scour page reads each area's stages from the one job. An area with an unlanded fix branch is refused, as a guided group refuses it. A run over
one area is unchanged.

Why (2026-12-21, weasel's fix run records): unguided runs put about 16 verifies and 9 landings per 100 defects on the
fleet, against about 5 and 6.5 for guided ones, and the fleet's backlog is what pooling is for. Unguided runs cost less
in model spend ($0.28 to $0.31 a defect against guided's $0.41 to $0.48, a similar share fixed); guided groups cost
about 20% more a defect than one-area guided runs of the same size and fixed 5 to 8 points fewer, so pooling is for
the fleet, not for dollars.

### Taking over a fix run

`skulkr scour drive <area> --take` turns the area's live fix run into a guided run under its own number
(`src/scourTakeover.mjs`, 2026-12-03). The batch its fixer is working becomes the guided batch, on branch
`scour<N>-<area>-b<k>`, the one the fixer would have made. When the fixer runs on this machine, its process group is
frozen while its tree's `HEAD` is fetched to that branch, so what it committed is kept and what it left uncommitted is
listed. Then the run is stopped, which takes the fixer down with it. A fixer on the fleet keeps nothing. The batches the
run finished stay on its record, and the guided branch stacks on them as its next batch would have. The batches it
never started are open again. A run that is already landing is refused.

On an area whose guided run is open, `--take` takes that run up for this session even while another live session
holds it, so a session can hand its guided run to another (2026-12-07).

## Stages

| Stage | Takes | Writes | Core action | UI expression(s) | User sees? | Exists today |
|---|---|---|---|---|---|---|
| **pick** | the partition, the registry, a budget | the areas to saturate, the frozen commit, the sources | The user (or a script) specifies a job | Whatever interface we use to pick an area from the map | Explicit | `scour run` picks areas by strategy within a budget (README "Choosing the next pass", 2026-11-25); `--at` and `--sources` on one area |
| **delve** | a picked area | one raw report per occasion, unmatched, under the ledger's `reviews/` | We run the job | Updates: progress bar and frequent log events/status updates | Explicit | `scour next <area>` from a session (the `skulkr-scour` skill), or `scour delve <area> --fleet`; the Codex skill and `ingest` bring outside reports |
| **fold** | reports not yet in the ledger | the ledger's distinct defects and sightings (the ledger matcher) | Job results binned in the ledger | Items in various results lists | Implicit? | `scour fold <area>`, run by every delve; ingest only stages a report for it (2026-12-04) |
| **judge** | the ledger | whether to scan again: the stop rule, and which source to add next from the per-source estimates | Flow control over scanning process | Prefs that govern batch flow control | Configured | inside the loop |
| **land** | a stopped ledger | `.skulkr/scour/<area>/<commit>/` and the registry lines it adds, committed to `main` | Saves results from recent scans to the database | | Automatic | `scour land`, run by hand; a fix run's landing also lands its area's ledger (2026-11-29) |
| **plan** | the registry's open saturation defects | a fix plan: groups similar defects and decides how/whether to assign them to fixers | Selects, batches, and prepares defects for fixing | The fix queue on the Scour page: what the next fix run takes, in what batches, with a way to hold a defect back | Implicit | yes: `scour fix` plans each run's batches (`src/scourFixPlan.mjs`, 2026-11-26), and the fix queue orders areas ("Fix queue") |
| **fix** | a fix plan | fixer commits, landed by the verify, batch, gate and merge that rounds also use | Writes, commits, and tests fixes. The kernel of the use case | | Implicit | yes: `skulkr scour fix` (2026-11-26) and `scour fix drain`; `--fix-only` rounds still take no scour defects |
| **triage** | an area's `question` verdicts, its design-sized defects the plan set aside, and its queued defects unread for a shared cause | rulings (`fix` with a direction, `dismiss`, `fixed`, `filed` against an existing to-do entry), read marks, and an ask list of what is a person's call | One model job per area opens the code and rules, unattended | The Triage tab of the queue pane, and each job in History | By default for an area awaiting a ruling, started as a fix run or delve ends; else explicit, like the others | yes (2026-12-20): `scour triage run|ls|drain` and `scour triage <area>` ("Triage"); `skulkr scour rule` still records a person's ruling |
| **close** | the landed fix | each defect's registry status, against its ledger id | Database changes and state updates visible on site | | Implicit | yes: the landing's record commit rewrites the registry from the committed fix records and rulings (`src/registryFixes.mjs`, 2026-11-28) |
| **compare** | landed ledgers and the rounds' estimates | how far each round's Chapman estimate, and each calibration factor, was from the saturated total for the same area | Update analytics in database | Charts and readouts in the app | Passive: always on the page, nothing to act on | no |

## What each hand-off holds

| From → to | The file |
|---|---|
| pick → delve | `<state>/scour/<area>/ledger.json` with its frozen `commit` and `files`, and no occasions yet |
| delve → fold | `reviews/unfolded-<NN>-<source>.md` beside the ledger, listed in its `unfolded` until fold takes them |
| fold → judge | the ledger's `occasions` and `defects`; every estimate is computed from these |
| land → plan | `.skulkr/scour/…/ledger.json` and `.skulkr/defects/<area>.jsonl` |
| plan → fix | the fix plan, computed when a fix run starts and never stored: batches of registry ids, each with the files they touch |
| fix → close | scour's own fix record: the fixers' verdicts, naming registry ids |

## Building the fix stage

**Built (2026-11-26): plan and fix.** `skulkr scour fix <area> [--dry] [--batch k,…] [--defects D1,…] [--size N] [--on <ref>] [--ready]`
(`src/scourFix.mjs`) plans the area's batches (`src/scourFixPlan.mjs`), runs each through a round's fixer job
(`area.mjs:fixInto`: verify and up to two repairs), and puts its commits on a branch of its own,
`scour<N>-<area>-b<k>`. Its record, one row per defect with its verdict, and each batch's commits, verify, repairs
and cost, is `<state>/scour/fix-<N>/record.json`. The run then lands (below). Locally, fixers run on this machine and
their verify and checks on the fleet (`runner: 'local'`, so `checksOnFleet` holds). A run holds its ledger as a delve
 does (`does: 'fix'`), so the Scour page shows it live, each batch's jobs read from the run's directory.

- **Fixed elsewhere** (2026-11-27): the plan leaves out every defect the registry records `fixed` (a round's fixer
  or a hand fix closed it), and the Scour page's shelf and fix queue plan the same way (`registryFixedIn`).
- **Sending defects again** (2026-11-27): `--defects D37,D22,…` makes one batch of exactly those defects, numbered as
  the first one's batch, for what a batch left unfixed. It refuses more than 16, a batch's cap, and names the plan's
  batches to send instead (2026-12-05), as `scour drive` does too: one guided fix had taken all 35 of an area's open
  defects as a single batch.
- **Stacking** (2026-11-27, `src/scourFixBase.mjs`): an area's fixes build on each other, so its newest
  `scour<N>-<area>-b<k>` branch holds all of them and lands alone. Each batch is fixed on the tip of the run's last
  batch that applied and did not fail its verify (a failed one keeps its branch, for a look, but nothing builds on it).
  A run starts from `--on <ref>` if given, else from the newest such branch the area's fix records name, unless `main`
  already holds it or it is gone, else from `main`'s tip; its opening line says which. Branches from one base had
  collided: weasel's batch of 21 pre-stacking branches failed almost wholly on conflicts between them.
- **One verify a run** (`src/scourFixVerify.mjs`, Mike, 2026-12-21): a run of several batches verifies none of them
  after its fixer. Each stacks on the last that applied, and once the last is fixed every commit the run made is
  verified together, from the run's first base (one commit of its tree on the `main` it merged, where a batch merged
  `main`), and repaired as one fixer's commits are. A repair's commits go on `<last branch>-v`, which becomes the last
  batch's branch. Every batch takes the verdict as its `verify`, marked `once`; the last batch takes the repairs and
  their cost. A failure no repair clears leaves the whole run unlanded, where a batch used to fail alone. A run of one
  batch, a pooled run, or a spot fix is verified after its fixer as before. Why: per-batch verifies put about 16 verify
  jobs on the fleet for every 100 defects an unguided run fixed, against a guided run's 5 (weasel's records, 2026-12-21).

- **Each defect's own stage** (2026-11-27): a scour fixer ends each commit with a `Defect: D12` trailer, which its log's
  commit line carries (`skulkr: commit 2/8 for D12: …`), so the shelf marks written, then checking, only the defects
  committed. Before a repair, `src/scourFixLay.mjs` lays the failing files at the batch's commits by the narrowest
  evidence (the file itself, a commit that added what the failure flags as `path: 64`, a file it names, the config's
  `gate.blame`, then import reach) and writes `repair-<k>.defects.json`; only those commits' defects show repairing.
  A batch without trailers, or a failure laid at none, reads as before. Each verdict other than fixed keeps the
  fixer's reason, shown on the defect's hover card.
- **Batches group for the fixer's sake, never by severity**: every open defect is to be fixed, so defects join one
  batch when they share a file a fix would touch or a stated cause, a group past the cap split in file and line order
  (2026-11-26). The symptoms of one cause a ruling names are one fix, never split, even past the cap ("One fix per cause", 2026-12-24). Groups that share nothing then fill batches to the cap, largest first, each kept whole (2026-12-03,
  from "Batching saves" below); before, only groups of one or two were packed together. A reviewer's file mention is resolved against the ledger's files and the full paths other defects
  name; prose in it is dropped.
- **Batch size** (2026-11-27): `--size N` (1 to 16; 16 unless given, 8 before 2026-11-28) caps how many defects a batch holds, and the run's record keeps it
  as `size`. With `--size`, `--defects` names the defects to plan at that size rather than one batch to send.
  `skulkr scour batches [--json]` lists every fix run's batches from `<state>/scour/fix-*/record.json` (its cap,
  defects, files, fixes, dollars, minutes, repairs), then dollars, minutes and the share fixed per defect at each
  batch size.
- **Batching saves, and costs nothing in fixes** (split run 2026-11-28, `scripts/fixSplitArms.mjs`). Two areas'
  open defects were split three ways, and each third was fixed at a different batch cap: `labkit.loupe.lens` in
  fixes 26, 29 and 30, `diagram-formats` in fixes 27, 28 and 31. Batch spend only; each arm holds different defects,
  so the comparison is between arms, not within a defect.

  | Area | Cap | Batches | Defects | Fixed | $/defect | Minutes/defect |
  |---|--:|--:|--:|--:|--:|--:|
  | labkit.loupe.lens | 1 | 8 | 8 | 8 | 0.51 | 7.0 |
  | labkit.loupe.lens | 8 | 1 | 8 | 7 | 0.58 | 2.8 |
  | labkit.loupe.lens | 16 | 2 | 16 | 16 | 0.41 | 2.5 |
  | diagram-formats | 16 | 1 | 16 | 15 | 0.28 | 2.5 |
  | diagram-formats | 8 | 2 | 16 | 15 | 0.40 | 3.5 |
  | diagram-formats | 1 | 19 | 19 | 12 | 0.47 | 4.5 |

  The cap-16 arm was the cheapest in both areas, 20–40% under the cap-1 arm, and took about half the minutes
  per defect or less. Bigger batches fixed no smaller a share: 31 of 32 at cap 16. The lens cap-8 arm's cost is
  its two repairs. Of the 7 diagram-formats cap-1 defects not fixed, 6 were called no defect, which says more about
  that third than about the cap. Minutes are inflated, since the fix queue ran beside the split.

  Over all 97 batches of fixes 1–31 (`scripts/fixBatchFit.mjs`), a batch costs about $0.14 + $0.31 per defect
  (90% bootstrap for the overhead −$0.01 to $0.28) and 3.5 + 2.6 minutes per defect (2.2 to 4.7). A defect alone
  costs about $0.45; at 16 it costs $0.32. On that, the default cap went from 8 to 16 (Mike, 2026-11-28); fix runs from then on show
  whether it holds beyond these two areas.
- **A recurrent defect is flagged, nothing more**: one seen in a quarter of its ledger's passes and at least five
  times (`saturate.recurrent`) is marked in `ls --json`, the defects table and the plan, and may later go straight
  to fix (2026-11-26).
- **First trial** (ui.components.Timeline, 39 defects in six batches, 2026-11-26): batch 6's two CSS defects, both
  fixed, one only after a repair, since the fixer cannot run browser tests and its fix failed in Chromium; $1.44.

### Landing

Built 2026-11-27 (`src/scourLand.mjs`). Once its batches end, a fix run lands the area's newest fix branch, which
stacking makes hold every unlanded fix of the area, through the rounds' own `batchAndTest`: batch with conflict
repair, gate, capstone repair, and the fast-forward and push of `main`. With `--ready` (also on `fix drain`) it
lands nothing and records the branch as `ready`, for the repository's own batching.

- **Names.** `config.mjs:namesFor(name, naming)` makes the name set; `cfg.names` is the config's, and a landing uses
  `scourCfgOf(cfg)`'s, prefix `scour`: the branch `scour<N>-<area>-b<k>`, the batch `batch/<date>-scour<N>`, `N` the
  branch's own run. Rounds' names are unchanged.
- **What `batchAndTest` is told.** `record(tree)` commits the record of every fix run whose batches the branch holds
  under `.skulkr/scour/fix-<N>/record.json`, lands the area's ledger as `scour land` would, and rewrites
  `.skulkr/defects/`. The ledger goes too because the registry closes only defects it holds: the 2,600 arm's parts,
  never landed by hand, read "not landed" after their fixes were on `main` (2026-11-29). `leftOut: null`, so a landing neither
  retries rounds' left-out branches nor records its own. A branch that does not land stays the area's newest, and the
  next fix run stacks on it.
- **Hand landings** (2026-12-23): a run stopped at ready leaves its branch for the repository's own batching, and a
  merge made that way writes no record, so the run reads as open and its defects as unfixed after `main` holds them.
  `skulkr scour land --hand [--dry]` (`src/scourHandLanded.mjs`) finds each run whose branch `main` holds but whose
  landing does not read as landed, sets its landing to `main merged <sha> by hand` (the first commit on `main`'s
  first-parent line holding the branch), and commits the runs' records, their areas' ledgers, and the registry as a
  landing's `record` does, on `<prefix>-scour-hand`, fast-forwarding `main` under the merge lock. It never pushes,
  whatever `git.push` says: whoever landed the fixes pushes them. It then frees the runs' areas (`clearStaleLocks`,
  which `scour ls` and `scour drive ls` run too): a guided run's session holds them while it lives, and weasel's nine
  runs of 2026-12-25 read as fixing after they landed. `--dry` lists the runs. Weasel's 45 hand-landed runs
  of 2026-12-23 read as open before it.
- **Left-out lanes** (2026-12-06): `record(tree, merged)` hears which branches the batch merged and commits only
  their lanes' records (`recordMerged`), so a lane the batch or the capstone left out lands no record and its defects
  stay open. A dropped scour branch is kept, never deleted as a round's is, and a run whose branch `main` does not hold
  records its landing as `left out: <branch> is not in main; …` (`landingOf`), which `landed` never reads as landed, so
  `scour drive <area> --land` or `scour fix <area> --land` lands it again. Weasel's guided fix 229 landed its record
  alone with all 35 defects `fixed`, and lost its branch, before this.
- **Carried runs** (2026-12-06): a landing sets `landing: landed with fix-<N>: …` on each run its landed lanes carried
  whose own record does not read as landed (`noteCarriedLandings`), so a guided run that stopped and was stacked on
  no longer counts as open. Weasel's guided runs 160 and 211 landed inside runs 162's and 207's landings and read as
  open until then.
- **Reverted fixes** (2026-12-03): before copying a run's record, the landing reads the batch's `This reverts commit
  <sha>` lines above `main`, and a `fixed` verdict whose commit one takes back becomes `not fixed (its fix <sha> was
  reverted before it landed)`, in the committed record and the run's own (`scourReverts.mjs:withRevertedShasRead`).
  Without it, core.core.ops D3 and D5, reverted on run 162 after run 160 recorded them, landed as fixed and left
  the fix queue.
- **Merging** (2026-12-02): once its gate passes, a landing waits up to `saturate.landCleanWait` seconds (1800) for the
  main checkout to be on `main` and clean before fast-forwarding, saying `land: waiting: <why>`; past that it gives up
  as before. The Landing panel shows a passed gate and that wait as stage 7, `merging`, rather than a branch "not
  landed". Rounds' landings do not wait.
- **What the panel says now** (2026-12-02): under each batch's head, the landing's newest line, or, while it waits on a
  repair, each repair's kind, area and its log's newest `skulkr:` line (`capstone repair of core.core.ops: on the fleet
  as weasel-verify-74c03cece7`), from `saturate ls --json`'s `landings[].repairs` (`scourLanding.mjs:repairsIn`). The
  stage badge adds the first repair's step (`repairing · verifying`).
- **The run's stage** (2026-12-10): the landing writes its run's `stage` on `fix-<N>/record.json` as it reaches each
  step (`fixRun.mjs:setRunStage`, the only writer): `verifying`, `boarding`, `waiting`, `combining`, `preflight`,
  `gate`, `repairing`, `merging`, then `landed` or `ended` as the run ends, with `landingSince`, when its landing began.
  The panel (`landingsIn`), the combining check and the train's `--land` wait read it; the log gives only each
  landing's lanes, batch and newest lines. A stage left mid-landing by a process that died reads as `ended` once no
  live lease holds the run, though a `fixing` run with no live lease stays `fixing`, as a guided run between sessions
  is; an old group's stage lives on its lowest member's record, the run it folds into. While the run repairs, the panel
  names its reland repair (`repair-reland-<k>.log`) where that is its newest repair, else the capstone repairs since it.
- **After it lands**, the area's fix branches `main` now holds are deleted, so the next run starts from `main`.
- **Landing train** (2026-11-29, `src/scourTrain.mjs`: two fixes kept landing at once, each gated in turn). The
  first fix run to reach its landing opens `<state>/scour/landing-train.json` and waits while another live fix run is
  verifying its last batch or is a `--land` run on its way, up to `saturate.landWait` seconds (0 since 2026-12-06, Mike: "everything should be able to overlap if there's free capacity"; it was 420, and a verified landing sat idle for a rider; `saturate.trains: false` turns trains off), and only for a run due within that: one verifying on the fleet is due at the median finished verify in the runner's job listing less its time so far, and the leader says which runs it did not wait for (`etasOf`, 2026-11-30), then until the merge lock is free
  and no other landing is combining its batch, which it does before taking the lock (2026-11-30). Until then it is
  boarding: a run reaching its landing while the train is open adds its branch and waits; the leader lands every branch in
  one batch, gated once, committing each area's record and ledger. A capstone failure laid at a rider is repaired as one
  laid at the leader, the rider's branch rebuilt under its own run number and base (2026-12-06). A rider the batch left out, or whose leader went red
  or died, has its branch put back at its tip and boards the next train, riding it or leading it, once; only a rider that train fails too lands alone (`boardTrain`, 2026-12-16, Mike: "if several branches are waiting on the fleet for a merge, batch them into one run": the riders of a red train each gated alone, one after another, while new trains queued closed behind them). A guided group rides or leads a train like any fix run, its other areas' lanes landing in the same batch (2026-12-15: groups used to land alone whenever a train was open, so windease's hybrid drives landed one gate at a time). A spot fix rides or leads a train like any fix run, so
  whatever is in line lands in one batch, but as leader it waits only for the merge lock and combining landings, not for runs about to land
  (2026-11-30). A leader's first gate runs with no preflight (`saturate.landPreflight: false`; a repair cycle keeps it unless every repair passed its verify (README "Preflight"), and so does a
  landing carrying a guided fix run whose commits no verify passed: its checks run once, in the preflight, 2026-12-02),
  and `boardWhileCombining: false` turns off the combining hold; each leader notes its waits and landing in
  `<state>/scour/landings.jsonl`, which `scripts/landingWatch.mjs` reads to judge both (2026-11-30). Gating takes about 5–7 minutes after a preflight
  (fix runs 60–68's logs), so a pair saves one gate for at most a 3-minute wait.
  A leader then takes the fleet gate before it closes (2026-12-07, Mike: "look into coalescing batches when this
  happens"): the gate is one at a time across tenants, so a landing used to close its train, take the merge lock, and
  wait out another tenant's gate alone while the next landings queued behind the lock, each to gate alone in turn. Now
  it says `train: boarding while waiting for the fleet, behind <tenant> round <n>` and boards meanwhile, closing when
  its turn at the gate comes. It lets the gate go as it closes, and its batch's gate queues again once the batch is
  built: only a gate that is running holds the fleet. Held from boarding to gating, the gate deadlocked weasel's 398
  and 412 against the merge lock (2026-12-08), and sat idle for 80 minutes while weasel's 1146 train repaired its
  batch's conflicts and 1133, built and holding the lock, waited to gate (2026-12-23).
  `saturate.boardForFleet: false` turns the boarding off.
- **Landing again.** `skulkr scour fix <area> --land` lands the area's newest fix branch with no fixing, for a run
  whose landing crashed, was stopped or went red: it reopens the run that made the branch (its number, directory and
  record, marked `relanded`) and lands as that run would have. Naming several areas (`scour fix a b --land`) starts
  each one's landing at once, its log in `<state>/scour/land-<area>.log`, and a `--land` run counts as landing soon to
  a train's leader until its log reaches its landing, so they share one batch and gate (2026-11-30).
- **Red landings repair themselves** (`src/scourReland.mjs`, Mike, 2026-12-08). A fix run whose landing ends with its
  branch not in `main`, after the last gate that tested the branch failed, hands that gate's failures (what `main`
  fails too already set aside) to a repair job on the branch, on its base on `main`. When the repair's verify passes, its
  commits go on the branch and the run lands it again, train and all; a repair that passes committing nothing lands the
  branch as it is, since its failures were not its own alone. Up to `saturate.relands` times (2); the run's record keeps
  each try under `relands` (`{ attempt, failures, ok, why, commits, verify, costUsd }`), and its log says `reland <k>:`.
  It stops at a failed or timed-out verify, a repair that does not apply, a gate naming no failure, and `scour halt`.
  Each try costs one repair job, at most `budget.fix` dollars, its verify, and one more landing's gate.
- **Close** (2026-11-28): the registry reads every committed fix record and the rulings file. Each defect takes the
  last word on its newest ledger sighting: the latest run's verdict (a `fixed` only from a batch whose verify passed),
  or a ruling made after that run started. A defect a later ledger found again is not closed by a fix of an earlier
  one, and one a round's fixer recorded fixed stays so. A ruling reaches the registry at its next rewrite.

### Ejecting

Built 2026-12-03 (`src/scourEject.mjs`; Mike: "disabling it for now and replacing it with an eject step"). A scour
landing whose gate goes red runs no capstone repair, no model job; `saturate.landRepair: 'capstone'` brings that back,
and the default `'eject'` does this instead, where the config has a preflight to run checks with:

1. **Retry.** The red result's own failures, after those `main` fails too are set aside, run again on the batch's tip
   (the preflight with the failing test files). If they all pass, they were flaky and the batch lands as it is.
2. **Blame.** For the failures that hold, the fix commits of every branch in the batch, in order. First read from
   git, no run (`src/scourEjectWhere.mjs`, Mike 2026-12-04: "bisect is a terrible way to do it if every step is a full
   run"): each error naming `path(line,col)` or `path:line:col` is laid at the commit that last wrote that line on the
   batch's tip, and one whose line no batch commit wrote, as when a type changed elsewhere, at the commits whose diffs
   add or remove a name its message quotes. The commit most pointed at, else one that alone changed a path the
   failures name, is checked once, by the preflight on `main` with every other commit cherry-picked (and without the
   fixes after it on its branch where those will not apply alone). Failing that, the shortest failing prefix is found
   by bisection, about log2 of the commit count preflights. A probe's verdict is by failing step, not error, so a
   probe failing typecheck for another reason reads as failing: one more reason to read git first. Before blaming,
   each probe beside the blamed commit runs once more; where a second reading disagrees with the first, the failure
   is flaky and the batch lands as it is (2026-12-04). A steady failure, a step `saturate.ejectSteady` matches
   (typecheck, lint), is never flaky: a commit git points at needs no second run, and a passing reading contradicted
   later sends the bisection below it.
3. **Eject.** The blamed commit is reverted on its branch, the revert's message carrying `Ejected: <failure>`. A
   conflict only on files it added that `saturate.ejectDrop` matches (a changeset a later commit retitled) is settled
   by deleting them; one that still will not revert alone is reverted with the fixes after it on its branch, so the
   branch lands what came before it (Mike, 2026-12-04). The batch is rebuilt and retested by the preflight alone, with
   the failed test files, and lands when that passes: a revert only removes code, so the checks catch what it breaks
   and the full gate does not run again (Mike, 2026-12-04). The gate runs only where that preflight gives no verdict.
   The loop repeats while each test fails fewer. The landing reads the revert as it reads any ("Reverted fixes"
   above): the defects land `not fixed` and are open again, to be fixed on their own. A branch whose commit will not
   revert even with its tail is left out whole. Nothing found keeps the batch red, for a person.

**weasel lands by capstone repair** (its `.skulkr/config.mjs`, Mike 2026-12-04, after its first real ejects
blamed wrong commits, gave up on a changeset conflict, and passed a type error as flaky), until this blame is proven on
a real batch.

Each ejection appends `{ at, area, ids, sha, subject, keys, branch, round }` to `<state>/scour/ejected.jsonl` (one line
per ejection, unpruned: a few hundred bytes each). `scour ls --json`'s `ejected` lists the defects an ejection named that
are still open, and the Scour page counts them in the header (the eject mark, red) and marks each in its ledger's
defects table, the failure that ejected it on hover.

`scour ls --json`'s `totals.closed` is the closed defects over every ledger, and each area's own ledger's `fixedEver` the
defects its ledgers have had fixed, the set-aside ones too and no other closing, each counted once (`src/scourTotals.mjs`): a split or a carry
copies a defect into its receiver while the donor keeps it. The page's header takes its closed count from the first, and
a live run's card shows the second in its title bar.

`totals.buckets` puts each defect of an area's own ledger that is not closed in exactly one bucket (`defectBucketsOf`):
`untriaged` (open, and triage has still to read it for a shared cause), `questions` (waiting on a person, as the Questions page lists them, triage's asks among them), `open` (the
rest open, waiting for a fix run), `ejected` (open after a landing ejected its fix, ahead of untriaged), `fixing`, and
`unlanded` (fixed on a branch `main` does not hold yet). The header shows them in that order, the order a defect moves
in, then closed with `unlanded` as its `+N`, the spot fixes open, the areas scoured beside the whole project's lines of code (`772.3k`, blanks and comments left out, `codeLines` in the listing; each area's own size on the page is its lines of code too, `areaCode` and a ledger's `code`, while its `lines`, and so the stop rule, the prices, the target it is cut to, and every per-kloc rate, count every line), and the going rate, so no defect counts in two of its figures
(Mike, 2026-12-21: "each item should appear no more than once in those buckets"). Before, open held the questions,
untriaged the questions triage awaited, and ejected a share of open.

### Pruning

A fix run's directory (`<state>/scour/fix-<N>/`) is nearly all logs and patch files: weasel's 889 runs held 3.7 GB of
them against 16 MB of records and reports (2026-12-14). Once a run has landed and `saturate.pruneDays` (3) days have
passed, its `.log`, `.own`, `.mbox`, `.txt` and `.err` files are deleted and a `pruned.json` says how much went; its
records, reports, costs and job markers stay, so History, the dashboard and verdicts read it as before. Each landing
prunes every run that is due; `skulkr scour prune [--dry]` does it by hand. A run that ended without landing keeps
everything, its patches included, since its branch may still land (Mike, 2026-12-14). `pruneDays: null` keeps every
run whole.

### Verify pool

Built 2026-11-30 (`src/scourVerifyPool.mjs`, `src/scourVerifyPoolRun.mjs`); on where `saturate.verifyPool` is
`{ hold, lanes }` (weasel: 600 s, 2) and fix runs use the local runner with their verifies on the fleet. Every verify
pays vitest's startup whatever it tests, so fixes that verify together pay it once. `scripts/verifyPoolSim.mjs` replays past verifies: with no hold a pool saves about 1% of
verify CPU, since fixes seldom finish together; a 10-minute hold saves 32% for about 8 minutes more wait per fix.

- **Requests.** With the pool on, a fixer's or repair's job hands back its commits with no verify in it, and the run
  queues a request in `<state>/scour/verify-pool/<plain|gui>/requests/`: its mbox, frozen commit and where its verdict
  goes. The run's log for that step is `verify-<label>-pool.log`.
- **Leading.** A waiting run that takes a lane's lease (`lane-<k>.lock`, `lanes` of them) leads. It holds, writing
  `hold.json` so no other lane leads meanwhile, while a live fix run outside the queue has a fixer or repair whose log
  shows `skulkr: final:` and has not come home, up to `hold` seconds from the oldest request; then it claims every
  request queued.
- **The pooled verify.** Each member's mbox goes on its own commit by `git am -3`, the tips are merged into one
  worktree, and the verify step runs once there over the union of their changed files; the GUI probe then runs once
  per member on its own tip, so each member's GUI part is asked for only where its own changes need it. A member whose
  commits don't apply or whose merge conflicts verifies alone. The checks are skipped where every member's own final
  check passed at its tip (`VERIFY_PROVEN`).
- **Dealing the verdict.** A passing pool passes every member. A red one lays each failing test file at the members
  whose changes reach it (`attribute.mjs`); those verify again alone, through the usual `verifyJob`, so a repair gets
  their own log and the frozen-tree check, and the rest pass. A failure no test file accounts for, a timeout, or a
  file no member reaches sends every member to verify alone. A pool of one is verifying alone.
- **GUI part.** Members whose plain part passed and whose probe asks for it queue in the `gui` pool the same way.
- **Repairs** of a failing verify never use it where the config has `checks.verify.repair` (2026-12-22): what failed and
  what the repair changed run in a job of their own (README "A repair's verify").
- **Landings** never use the pool: a landing's conflict and capstone repairs verify alone, ahead of fixes on the fleet.
- **Bounds.** A request goes with its run's answer; a pool run's directory is deleted after a day, and a pool worktree
  whose process died is removed by the next leader.

### Fix queue

Areas waiting for a fix run, in order, in `<state>/scour/fix-queue.json` (`src/scourFixQueue.mjs`). `skulkr scour fix
add|drop <area>…` edits it and `fix ls` prints it: the areas a live fix run holds first, by batch and the run's defects worked through across all its batches (`fixing 2/3 · 9/17`, 2026-11-29), then each queued
area's defects no fix run has settled and the batches the plan makes of them: areas whose delve is complete (it stopped on a gate of
the stop rule) and with at least `saturate.fixFirstMin` open defects (3) first, then the most open defects, then queued
order (2026-11-28; the minimum, so a finished area's leftovers wait behind big ones, from 2026-11-28 ~21:35). Each queued row
also lists its blocking defects, those seen `saturate.stopSeen` times since their last spot fix that no ruling has closed,
most-seen first (`blocking` in the JSON, 2026-11-30): closing all of them is what clears the row's spot mark.

An area also joins the queue's end, whatever its delve's state, once it holds a defect whose standing ruling is `fix`
and that is still open (`queueRuledToFix` in `src/scourSpent.mjs`, 2026-12-06): `scour rule` and each check of the
drain queue it, so a ruling on an area never delved to a stop (weasel's `hud.host` D1, 0 passes) is fixed rather than
waiting on a delve that will not queue it.

The Scour page draws each row's figures from its area's served tally of defect states (2026-12-10): Open (less those
waiting on a question), Questions, and Closed, followed by a `+N` in a softer lime (Mike's pick) for those fixed on a
verified branch whose run has not landed, as the header's closed count shows them (Mike, 2026-12-11). A live fix run over several areas is one row, as it is one card and one History
row.

Every area with defects open to fix lists too, queued or not, after the queued ones in the same order (Mike,
2026-12-08): a fix run that leaves defects, or a delve that never stops, queues nothing, and `fix ls` once showed
blits 6 of its 35 such areas. `fix drop` on one only gives up its queued place; `skulkr tier <area> off` keeps it off.

A cut splits the queued rows (Mike, 2026-12-01): the drain runs the areas above it, and nothing takes those below.
`skulkr scour fix run <area>…` queues any of them that left the queue and sets the areas above it, in `<state>/scour/fix-run.json` (`src/scourCut.mjs`), and
starts a drain, detached and logging to `<state>/scour/fix-drain.log`, unless one is live (`fix-drain.json` holds its
pid); `fix run` with no areas puts the cut back at the top. Those areas list first, and `fix ls` draws the cut under
them. `skulkr scour fix drain [--lanes N]` is the drain: whenever fewer fix runs than its lanes ("Lanes") are
live and still fixing, counting runs started by hand but not one past fixing that only waits to land (2026-11-30:
landings wait on the merge lock, and runs finishing meanwhile land with it), it takes the first area above the cut off
the queue and the cut's list and starts `scour fix <area>` as a detached process logging to
`<state>/scour/fix-<area>.log`, a small area pooled first with the areas a guided drive on it would take ("Pooled fix
runs"; a pooled run takes one lane). The drain ends
once nothing above the cut is queued and its runs have ended, so the cut is back at the top. A run that dies before
its lease, or whose fixer never launches (it stops there, recording no verdicts and exiting 75), puts its area (every area, pooled) back at
the head of the queue and above the cut, and stops the drain, since its next run would fail the same way. Each run claims its own
`fix-<N>` directory, so lanes started together never share a number.

The Scour page's queue pane switches between Delve and Fix. Fix is weasel's `ItemList`: the live runs, then the
queued rows with the cut, labeled `drag to set active items`, under the areas the drain runs; the pane's head ends in
a dot for the shown queue's drain, lit while it runs, its pid on hover (2026-12-02). Dragging the cut, or moving it with the arrow keys once focused, sets them; a row dragged across it joins that
side, and one dragged among those below bumps the order as before. With nothing above it, the cut sits above the
first row (`ItemList`'s `minGroup: 0`). A column sort orders the rows
on each side of the cut on its own, so the cut stays and still drags (2026-12-04); a row dropped in a sorted view lands
where it was dropped among the rows as drawn, and the sort turns off to show it (Mike, 2026-12-14).

### Delve queue cut

The Delve queue has a cut too (Mike, 2026-12-01): the delve drain delves the areas above it to their stop rule, and
nothing takes those below. `skulkr scour delve run <area>…` sets them, in `<state>/scour/delve-run.json`
(`src/scourDelveCut.mjs`, through `scourCut.mjs`, "Queues"), and starts a drain, `skulkr scour delve drain`, detached and logging to
`<state>/scour/delve-drain.log`, unless one is live (`delve-drain.json` holds its pid); `scour delve run` with no areas puts the
cut back at the top. Whenever fewer delves are live than its lanes ("Lanes"), counting delves started by hand, the drain takes the first area above the cut no scour
holds (a delve, or a guided fix waiting to land: that one stays in the cut until let go), drops it from the cut and its bump, and starts `scour delve <area> --sources … --at-least 1` locally, logging to
`<state>/scour/delve-<area>.log`. An area queued by hand delves at least once, whatever its stop gates and pass
limits say (Mike, 2026-12-14): its first round skips them, and every round after follows them. An area reviews with the sources it was cut with, `scour delve run <area>… --sources
codex` (kept in `<state>/scour/delve-sources.json` until its delve starts, and through a later cut that names none
while it stays above the cut), else the agents table's delve sources (README "Agents") as the delve starts (Mike, 2026-12-05; the
table's since 2026-12-21). A delve that dies before its lease puts its area back at the head of the cut,
to be tried again after a poll, the drain's log quoting the end of its log; a second such death in a row stops the drain
(2026-12-14: one transient death stopped windease's drain with 18 areas above the cut). The drain ends once the cut is empty and its delves have ended.

`skulkr scour delve new [--lanes N] [--sources a,b] [--dry]` (Mike, 2026-12-19) adds every area with no ledger yet to the
cut, after the areas already there, by priority and then id, and starts the drain as `delve run` does, `--lanes` setting
the lanes' `delves` first. It leaves out an area that is off, one holding no file, and a split's part whose parent has a
ledger, since the split gives the part one from its parent's (`unledgeredAreasOf`).

On the Scour page the Delve list is an `ItemList` like Fix's: the live delves, the
planned areas (below), which no cut takes, then the queued rows with the cut (an area a fix run holds keeps its row,
marked `locked: fix <N>`, and the drain passes it by until the run lets it go; Mike, 2026-12-15), which drags and moves by key as Fix's
does (`useQueueCut.ts` holds both lists' cut and drag).

### Queues

Fix, Delve, Split and Triage are one kind of queue (Mike, 2026-12-01: "genericize queue to apply to any action"). Each keeps
its cut in `<state>/scour/<kind>-run.json` and its live drain's pid in `<kind>-drain.json`, and every drain runs one
loop, `drainCut` in `src/scourCut.mjs`. A queue supplies only what it takes next and how it starts one. On the page,
every list draws through `QueueFrame.tsx`: its rows and the cut.

Each queue answers the same commands, its kind first (Mike, 2026-12-14): `skulkr scour <delve|fix|split|triage> run [areas…]`
sets the areas above its cut and starts its drain, `run` with none clears the cut, `ls` prints it, and `drain` is the
drain `run` starts. Only the fix queue has `add` and `drop`, since the delve, split and triage queues hold every area that
qualifies. The verb may come first (`scour run delve a`), the one order slip the two words allow
(`src/scourQueueWords.mjs`); a form from before (`scour cut`, `scour queue …`, `scour split cut`, `run --cut`, `fix
--queue`, `split --queue`) still runs and prints its new spelling. `run`, `add`, `drop`, `ls`, and `drain` cannot
name an area.

The **split queue** holds delved parents whose parts have no ledger yet ("Subareas"), which `scour split` skipped
because a fix run or delve held them. `skulkr scour split ls` lists them, and `scour split run <parents…>` sets those
above the cut and starts the drain, `scour split drain`. The drain splits each parent in its own process as soon
as nothing holds it, and ends once the cut is empty. A split costs no model call, so `scour split` with no words still
splits every free parent at once. The Split tab shows only while a parent waits or its drain runs.

Each split appends a `kind: 'split'` line to `history.jsonl`, and History shows it as `1 → n`. A split from before
these lines is read back from its parts' ledgers, which name their parent and its commit (`carried`), and is dated
by when its first part's ledger directory was made (`src/scourSplitHistory.mjs`). A line also records its `moves`:
each part's defects as numbered in the parent and in the part, and the files that moved with each one's lines. It
records `by`, what started it (the delve cut, an area's first ledger, `scour carry`, the split cut), and `cause`
(`src/scourMoveWhy.mjs`): the commit the areas were cut at, the rule that cut them, the commits that changed their files
since the donor's ledger, and the areas that traded files with the donor's before and after, with their files and lines.
Clicking the row shows all of it in the detail panel (`SplitDetail`), with each defect's claim. An older line's moves
are read back from the ledgers, its files' lines from git at the donor's commit, and its why asked of
`skulkr scour why <area> <commit> <when> [files…]`, which takes `main`'s tip at the line's time as the cut (2026-12-11).

### Lanes

Each drain keeps a number of runs going and, as one ends, starts the next (Mike, 2026-12-01). `skulkr scour lanes`
prints and sets both drains' (`src/lanes.mjs`): `delves` and `fixRuns`, how many delves and fix runs at once, at least
one (`saturate.delves`, 2, and `saturate.fixLanes`, 1, until set), and `delveRefill` and `fixRefill`, on until set
off. The sources a queued delve reviews with, unless it was cut with its own, are the agents table's (`skulkr agents
sources`, the dashboard's Agents tab; README "Agents"), the tenant's own row where it has one; `delveSources`, a lane until 2026-12-21,
is ignored and dropped at the next write, and `--delve-sources` is refused with a pointer to the table.
With a refill off, a drain starts none past its first lanes' worth, so a run that ends is not replaced, and the drain
ends with its last, leaving the rest above the cut. They live in `<state>/limits.json` beside a round's
`review`/`fix` limits (hence `fixRuns`), read again at every check, so a live drain follows a change; the fix drain's
`--lanes N` sets `fixRuns`. The dashboard's Prefs dialog shows them on its Runs tab as the tenant's, not the browser's.

### Planned delves

A `scour run` over named areas keeps the ones it has still to delve in `<state>/scour/plans/<pid>.json`
(`src/scourPlans.mjs`), rewritten before each delve and deleted when it ends; a plan whose process died is ignored and
deleted by the next run's write. The Scour page's Delve queue lists planned areas first, oldest plan first, above the
areas above its cut and the ranked rest (2026-11-29). A lone `scour delve` plans nothing beyond its own area, so a batch of delves meant to
show as planned goes through one `scour run <areas…>`, `--fresh` included.

### Cycles

An area is cycled once a fix run has landed for it (`src/scourCycles.mjs`): its first delve and fix cycle is done. Both
queues take every cycled area after those still on their first cycle, the delve queue after its `low` tier, the fix
queue before everything else it sorts by (Mike, 2026-11-28, until a repeat cycle is smoothed). An ingested report is no delve: History reads none from it, so it opens no cycle (Mike, 2026-12-03).

The dashboard's Cycles table gives each cycle one row: its delves, and every fix run before the next delve, together
(Mike, 2026-12-18). A defect several of those runs took counts once, by History's `retaken`. Fix runs with no delve
before them are one row, dated by the ingested or inherited review they answer (the ledger's `passes` and
`inheritedAt`), so only the current cycle can lack a date.

### Canceling

`skulkr scour halt <area>…` asks the process holding the area's ledger to end once its current pass or batch is done
(`src/scourHalt.mjs`, 2026-12-02), in `halt.json` beside the ledger, naming that process's lease so it reaches no later
run. A delve folds the pass and ends, its history's `why` reading `canceled`; `scour run --by cheapest` takes the area no
further. A fix run lands what its finished batches fixed, its record marked `halted`, and the rest stay open. A run only
landing, or a fix run of one batch, is refused. A process started before this was built does not read the ask. A
guided fix run ("Guided fix runs") is dropped at once.

### Pausing

`skulkr scour pause delve|fix…` pauses delves, fix runs, or both when both are named, until `scour pause --clear`
takes it back (both when it names neither); a bare `scour pause` only says what is paused (2026-12-15: it used to pause
both, and a session pausing by mistake held windease's queues) (`src/scourPause.mjs`, Mike, 2026-12-13). A live delve holds before its next pass and a fix run before
its next batch, keeping its lease, worktree and place, and goes on from there once the pause clears; a fix run's
landing, once its batches are done, is not held. Each drain starts nothing while its kind is paused and waits rather
than ends, and a session's `scour next` answers `pause`. A halt ends a held run at once. Guided runs are not held. The
pause lives in `<state>/scour/pause.json`. A live run's `paused` says its kind is paused and `held` that it holds
now, its log's last line its wait; the Scour page's run card reads them as a `pausing` or `paused` badge (2026-12-14).

A Claude account near a limit holds its delves, fix runs, triage, and drains the same way, by itself (README "Quota",
2026-12-24), and each goes on once the account may run. A halt ends a held run at once, and `scour halt` takes a
one-batch fix run while it is held, which it refuses otherwise. A run whose job a usage limit stopped is parked until the
reset and can be halted the same way (README "Limits"). `scour next` answers `pause`.

### Bumps

`skulkr scour bump <area>…` puts areas at the head of the delve queue, and `--fix` at the head of the fix queue,
queuing them there if they weren't; `--clear` takes a bump back (2026-11-28). Where the queue's cut has areas above it, a bump puts
its areas first among those, so the drain takes them next; with none above it, nothing is set to run, and a bump starts nothing.
`--below` orders only the rows below the cut, as a drag there does (Mike, 2026-12-22). The Scour page's queue marks a bumped row with a bolt before its area
(2026-11-30), except one bumped only to hold its place: `--keep <area>,…` names those, kept in `bumps.json`'s `kept`, as a
drag sends the rows above the one it moved (Mike, 2026-12-07). A fix run takes its area off the fix queue and its bump when it starts, as `fix drop` does, so a run
started by hand leaves no queued place behind. Bumps live in `<state>/scour/bumps.json`
(`src/scourBumps.mjs`), newest first, and each queue reads them before its own order, so the newest bump goes first.
A delve bump clears when `scour run` starts that area, a fix bump when the drain starts its fix run. A finished job also gives up its queue (`src/scourRelease.mjs`, Mike, 2026-12-03): a delve that stops, by its stop rule rather than a halt, leaves the delve queue's cut and its bump, and a fix run that lands, guided or not, leaves the fix queue, its cut, and its bump. A pinned area keeps its places, and so does an area a fix hold keeps queued for a ruling. A delve bump on
an area the stop rule has taken out of the queue does nothing. The Scour page's detail panel has a Scour and a Fix
button beside the area's title, each a bump; a button is off while a run of its kind holds the area, while the area
already heads that queue, or (Scour) while the stop rule holds it, its tooltip saying which. A `scour run` already
under way keeps the order it started with.

The Scour page's Queue sets the order by dragging (2026-11-30). Dropping a row bumps the queue's new order from its head
through that row, so every row above it stays above it, and earlier bumps keep their places after those. Alt+↑/↓ moves a
focused row one place, and a double click on a row below the cut moves it to the head of the rows below, as a drop
just under the cut would (2026-12-02). A column head sorts the view (ascending, descending, then queue order) without touching the
order; a drop while it does sets the order as drawn, from the head through the dropped row, and turns the sort off
(Mike, 2026-12-14).

### Rulings

A ruling answers a fix run's `question` verdict or a design-sized defect the plan set aside to ask (`src/scourRulings.mjs`,
2026-11-28). The usual place to give one is the dashboard's Questions page (`#<tenant>/questions`, 2026-12-21; Mike: "i
want to remove the cli from the normal flow in most cases"): it lists every defect waiting on a person, shows each with
its code, and records a ruling or sends the area to triage. The CLI stays: `skulkr scour rule <area>` lists what on the
area awaits one, and `skulkr scour rule` alone what awaits one in every area; `skulkr scour rule <area> <ids…>
fix|dismiss|filed|fixed --why "…" [--in <where>]` records it, as the page's `rule` route does.

What waits on a person is one list (`src/scourQuestions.mjs`), served as `scour ls --json`'s `questions` and printed by bare
`scour rule`: every defect whose served state is `question` (a fix run's question, a design-sized defect, or a registry
line whose status is `question`), and every defect on triage's ask list with no ruling, held or not. The Scour page's
header counts that list, so the header, the page, and the CLI agree.

| Ruling | Shelf shows | Fix plan |
|---|---|---|
| `fix` | `to fix`, with the verdict it overrides; `symptom` where the ruling named several defects as one cause's, naming the cause (`F252`), its other symptoms on hover (Mike, 2026-12-22, 2026-12-24) | taken again; a design-sized one is batched, not asked, its `why` handed to the fixer as the direction (2026-11-30) |
| `dismiss` | `not a defect`, verified, so closed | left out |
| `filed` (needs `--in`, where it is tracked) | `filed`, closed | left out |
| `fixed` (needs `--in`, the commit that fixed it, as for a hand fix; free text, "weasel <sha>" or a spec's path as well) | `fixed`, verified, so closed | left out |

Each ruling is a line in the project's `.skulkr/scour/rulings.jsonl` (area, the ledger's frozen commit, defect id,
ruling, `why`, `in`, date), committed alone on the branch the project's checkout has out. The last line on a defect
stands, and a fix run started after it outranks it. The registry reads them too ("Close" above).

### Symptoms

A defect's `cause` is what one reviewer saw from one defect, so defects that share a wrong design arrive as separate
local causes, and a fixer patches each. Of the 354 queued in weasel on 2026-12-20, read by hand, about a quarter
were of that kind. So whoever rules on questions also reads the fix queue for them (Mike, 2026-12-20; the `skulkr-rule` skill says
how). `skulkr scour symptoms [<area>]` (`src/scourSymptoms.mjs`) lists each open defect in a queued area that has no
ruling and no read mark, with its recorded cause and what it recurs from; bare `skulkr scour rule` ends with their count.
A symptom takes a `fix` ruling whose `why` names the cause, which the fixer is handed as its direction; `--read` marks the
rest, in `<state>/scour/symptoms-read.json`, by area and ledger commit, so a new ledger is read again. The triage
stage ("Triage") does this unattended, and rules on questions in the same job; the fix drain waits for it.

### One fix per cause

A `fix` ruling over several defects names one cause, and that is one fix with an id of its own (`causesIn` in
`src/scourRulings.mjs`; Mike, 2026-12-24: "would it be cleaner to consolidate common symptoms with the same cause into a
single fix? with a new id if necessary"). The id is its lowest symptom's number behind an `F`, D252 and D255 making F252.
Nothing records it, so every ruling made before has one, and it changes only when that symptom is ruled on again apart.

- **The defects stay beneath it.** Estimates, the stop rule and prices count each defect's sightings, the matcher needs
  each one's own wording, and a grouping can be wrong. Verdicts, `Defect:` trailers, and the registry stay per defect.
- **One fixer has all of it.** `fixPlanFor` never splits a cause between batches, and `--defects` naming one symptom
  takes its open fellows along. The fixer is handed one entry, `[F252]`, with the direction once and the symptoms
  beneath: one change, checked against each symptom, and a verdict line for each, so one the change does not reach is
  reported apart.
- **It counts once** while open: in the fix queue's order and Open column, `saturate.spotWhole`, an area's open count, and
  the header's (`folded` on a served tally says how many symptoms that leaves out). Closed counts, and an estimate, are of
  defects.
- **In the defects table** it is one row that opens to its symptoms, with the worst severity, the most sightings, and
  where each symptom's fix stands. Symptoms closed while others are open list among the resolved.
- `scour rule <area> F252 <ruling>` rules on every symptom.

Before this a direction reached each symptom apart, and a plan of over 16 defects could hand one cause to two fixers: up
to 110 of weasel's 1,183 causes then on record, and 17 of blits' 127, by replaying the batching.

### Triage

The triage stage rules on an area's questions and reads its unread queued defects for shared causes, as one model job per
area, in place of a session running the `skulkr-rule` skill (Mike, 2026-12-20: "just make it a separate new stage in the
pipeline … tie it to specific models/prompts just like the other steps"; "let's merge this step with the
question-answering step and call it triage"; spec `docs/superpowers/specs/2026-12-20-triage-stage-design.md`).

- **What it takes** (`src/scourTriageWork.mjs`): what bare `scour rule <area>` lists (a fix run's `question`, a
  design-sized defect the plan set aside), and the area's open defects with no ruling and no read mark, less those
  settled for the queue: put on the ask list, or left out of a reply (`attempted`). Settled ids stay unruled and unread for
  a person, kept in `<state>/scour/triage-ask.json` by area and ledger commit as read marks are; new defects a delve adds
  queue the area again.
- **The job**, `skulkr scour triage <area>` (`src/scourTriageStage.mjs`): holds the ledger (`does: 'triage'`), checks
  `main`'s tip out in a scratch worktree, and runs the agents table's `triage` row (kind `read`: Claude's reviewer tools without
  writes, Codex's `read-only` sandbox; Claude on opus at medium effort, built in) on `briefs/triage.md` within
  `budget.triage` ($3). It rules first and asks a person only what the project's instructions file (`CLAUDE.md` or
  `AGENTS.md`, which the job loads and the brief names) leaves open: where a rule there picks between behaviors, it
  rules by that rule and names it, even where the choice changes public API, what users see, or product behavior
  (2026-12-21, Mike: blits' 22 asks, of which a correctness rule settled eight; 2026-12-22: of 15 asks, 5 more were
  settled by blits' "Correctness comes first" and demo rules, asked as "product behavior" or "a person should pick").
  What stays a person's: a number nobody stated (a tolerance, a threshold), feel or look where nothing is wrong either
  way, reversing a decision recorded as deliberate, and a cause to file that no to-do entry covers. Each ask carries
  `unsettled`, the rules it weighed and why none settles it; a reply with an ask that lacks one records nothing. Its reply is one JSON object of `rulings`, `ask` and `read`. It may rule `filed` only against an
  entry the project's to-do file (`causes.todo`, `docs/TODO.md`) already holds: `in` quotes that entry's first words, at
  least four, and the file at the commit it triaged must hold them (bold marks and line breaks aside); the ruling records
  `in` as `docs/TODO.md: <those words>`, as a person's does. Writing a new entry stays a person's, so one goes in `ask`
  (2026-12-22, Mike: of blits' 15 asks that day, 4 were defects an entry already covered, the reply itself naming it).
  One id twice, an id it was not handed, a `filed` whose words the to-do file lacks, a `fixed` naming no commit the
  repository holds, or an awaiting id in `read` records nothing. Otherwise its rulings go in one commit of `rulings.jsonl`, its reads are marked, its asks and the ids
  it left out are settled, and the spot and fix queue updates a ruling makes follow. Its cost goes on
  `<state>/scour/usage.jsonl` and a `kind: 'triage'` line on History; a job whose reply records nothing still writes
  that line, with `failed` saying why. A git index locked by another process is waited out for half a
  minute, before the model runs and again as the rulings are committed; one still locked before the model runs ends the
  job there, at no cost, naming the lock. The drain starts no job while a lock over 30 seconds old
  stands, saying so in its log, and a job a lock failed does not count against its area (2026-12-24: locks left standing
  had failed 107 jobs, 103 of weasel's and 4 of blits' `core.marks.listed`, $117 of replies lost). The line counts what came of it (`triageOutcomesOf`): `symptoms` sent to one fix, of
  `causes` shared causes; questions `answered` and `forwarded` to a person; and questions `raised` on defects nobody had
  questioned, which History names beside those sent to fix, dismissed, already fixed, filed, and undecided (Mike, 2026-12-22). Each job takes a number (`run` on both lines, `#N` in its log) from the sequence
  fix runs share (`claimRunIn`, which counts `fix-<N>` and `triage-<N>` in the scour state directory), so one number
  names one job of either kind; History shows it as a teal tag. The ask list and read marks are rewritten under a lock (`updateJson`), so two
  lanes ending together keep each other's.
- **While it runs**, its card shows the defects it was handed as tiles, the area's files it has opened, and what the model says
  and reads, from `scour.log` and `jobs/triage/reading.log` in the area's ledger directory; the job directory goes as it ends.
- **The queue** (`src/scourTriageQueue.mjs`): every area not off with something to triage, those on the fix queue first
  in its order, then by priority. `scour triage run <areas…>` sets the cut and starts the drain, `ls` lists it, `drain
  [--lanes N]` is the drain, as many jobs at once as `lanes`' `triage` (`saturate.triageLanes`, 1; `scour lanes --triage
  N`).
- **By default** every question goes through triage (Mike, 2026-12-22: "all questions should go through triage and only
  the ones that don't have obvious answers should be kept"). An area with a defect awaiting a ruling (a fix run's
  `question`, a design-sized defect the plan sets aside) is above the cut without being put there, after the cut's own
  areas, and `triage ls` marks it so; and every `scour fix` and `scour delve` that ends, landed or failed, from a drain
  or by hand, starts the triage drain where none is live and an area is due (`startTriageWhenDue`). Areas with only
  unread defects wait for a cut, since reading them costs a job an area, unless they are above the fix queue's cut (below).
  A job that records nothing counts against what it was handed (`failed` in `triage-ask.json`), and after two such jobs (`TRIAGE_TRIES`) the drain stops
  taking the area by itself; `triage run` still takes it. `saturate.triageAuto: false` leaves triage to `triage run`
  (before 2026-12-22 that was the only way, and nine of blits' areas held untriaged questions). The Triage tab shows while an area waits, an ask stands or the drain runs: an area a triage job holds heads it,
  marked `▸ triaging` with how long it has run (its row's `since`), and the ask list follows the queue as "Asks a
  person", by area. The fix queue's rows carry their `untriaged` count, the unread ones (those awaiting a ruling are their questions), as a stethoscope pill. The header counts the unread ones over the whole triage queue, ahead of open questions, while any wait
  (Mike, 2026-12-20; those awaiting a ruling count as questions there since 2026-12-21).
- **Fix waits for triage** (Mike, 2026-12-24; before, an area triage had not reached was fixed without it): the fix drain
  passes over an area above its cut while it holds a defect unread or awaiting a ruling (`holdsFix`), saying so where
  nothing else can start, pools none, and starts the triage drain for it. An area two triage jobs failed on goes to its
  fixer unread, so none is stuck. A `scour fix` or drive by hand does not wait, nor does anything with
  `saturate.triageAuto: false`, where nothing would read it unasked. A job typically cost $1.11 on weasel and $0.60 on blits.

## Per-pass capacity

A reviewer pass finds about 3 defects whatever the area's size: 2.3 under 1k lines, 3.2 at 4k+, so findings per
line fall 6× while no pass comes near its $8 budget. To learn what sets that ceiling, one experiment (2026-11-28) gave
`core.canvas.part1` (39 files, 5,199 lines, weasel `ce42565de6`) three Claude passes under each of five setups, each
in its own state:

| Setup | Lines | Findings per pass | Distinct | Cost | $ per defect |
|---|--:|---|--:|--:|--:|
| old brief, medium effort (baseline) | 5,199 | 3, 1, 2 | 5 | $5.00 | $1.00 |
| old brief, high effort | 5,199 | 1, 2, 2 | 5 | $6.34 | $1.27 |
| "Be complete" brief, medium effort | 5,199 | 1, 2, 2 | 4 | $4.42 | $1.10 |
| first half of the files, as its own area | 2,607 | 1, 2, 2 | 4 | $3.44 | $0.86 |
| second half | 2,592 | 1, 1, 4 | 5 | $2.89 | $0.58 |
| both halves together | 5,199 | | **9** | $6.33 | $0.70 |

Read by hand, the five ledgers hold 17 distinct defects, and only 5 were found by more than one setup. The halves
found 9 against the baseline's 5 for 27% more money: 7 the baseline missed, while the baseline found 3 they missed.

- 😇 **Halving the area found more defects per pass.** A pass found 1–4 defects over 2.6k lines and 1–3 over 5.2k,
  so how much one pass can attend to, not its budget, sets the plateau.
- 😈 **High effort bought nothing:** the same 5 distinct for 27% more, and passes twice as long.
- 😈 **The "Be complete" brief bought nothing here:** 4 distinct, findings per pass unchanged. It is still to be
  measured on real delves over 4k+-line areas (docs/TODO.md).

Three passes per setup is a small sample, and with so little overlap the area is far from saturated, so each setup
drew from a large pool. The split's lead is the one result large enough to act on. Every pass reported all its files
read, because its prompt preloads them, so files read says nothing here.

## Scan

`skulkr scour scan <area>` (`src/scourScan.mjs`, Mike, 2026-12-17) has a model served by LM Studio read an area and list
possible bugs, its **leads**. The reading costs nothing, so the question is what it costs Claude to sort the leads. A
scan never writes a ledger, so no estimate, price, queue, or stop rule sees it.

    SKULKR_BASE_URL=http://host:1234/v1 SKULKR_MODEL=<id> skulkr scour scan <area> [--at <sha>] [--passes N]

- **Bundles** (`src/scanBundle.mjs`): the area's files at the commit (`--at`, else `main`'s tip), every line numbered,
  then the files that import them or that they import, marked as context. A bundle holds at most `lmstudio.bundleTokens`,
  estimated at 3.5 characters a token. An area over that becomes several, files that import each other together. Context
  that does not fit is left out, tests first and then the largest; a file over the budget goes alone. The log names each
  file left out, and each workspace package imported by name, which is not followed.
- **Passes:** each bundle is read `lmstudio.passes` times, `lmstudio.concurrency` requests at once, with `briefs/scan.md`
  and the project's reviewer rules. The model gets no tools. A reply short of its closing line is asked for once more.
- **Failures** (`src/lmstudio.mjs`): a server that is off, or does not offer the model, ends the scan before anything is
  sent. A timeout, a dropped connection, or a context overflow fails that one pass, and the report counts it. A bundle whose
  prompt did not fit is not sent again; one whose reply ran out of context is, on the next pass. LM Studio
  may cut a long prompt without an error, so three more count as overflows: a bundle estimated over the context the model
  is loaded with, where LM Studio's own listing (`/api/v0/models`) gives it, which is not sent; a prompt the server counts
  as far fewer tokens than its length allows; and a reply with no token count. A smaller cut can still pass, so the report
  lists the tokens read beside the estimate for each pass.
- **Leads** (`src/scanLeads.mjs`): a finding that cites no file of the area, or a line the file lacks, is dropped and
  counted. Findings of different passes within ten lines of each other, whose claims share 0.4 of the shorter one's
  words, are one lead, which keeps the passes that found it. `leads.json` and `report.md` are written after every read, so
  a scan stopped partway keeps what it found. The report names each file no pass read, and `--score` marks the misses in them.

Load the model with a context of at least twice `bundleTokens`, since it thinks and replies in what the bundle leaves.

Three flags have Claude judge the leads (`src/scanJudge.mjs`), one job at a time, from a worktree dropped afterward, or by the
project's next judging scan if this one is killed:

- `--score` matches the leads against a landed ledger with the ledger matcher: the one at `--at`, else the area's with the
  most passes. The scan then reads that ledger's commit and files. Its key is the confirmed defects that a pass over that
  same commit first saw (`src/answerKey.mjs`), plus any `--key D1,…` adds after a check by hand.
- `--verify` gives every lead to one read-only reviewer (`briefs/scanVerify.md`, at most `budget.scanVerify`, $3), who
  tries to disprove each: `confirmed`, `rejected`, or `unresolved`. It is not told what the ledger holds or how many
  passes found a lead.
- `--prove`, with `--verify`, has a second job (`briefs/scanProve.md`, at most `budget.scanProve`, $5) write tests for the
  unresolved. A test that fails on the claimed behavior confirms its lead; one that passes settles nothing. The tests are thrown away.

With no leads, no job starts. A step that fails is listed in the report and the scan's results stand, and a job that shows
metered usage stops those after it unless `--metered`. The report gives hits, misses, and false alarms, also by how many
passes found each lead, and Claude's dollars per confirmed lead, the number to set beside a paid reviewer's cost per defect.

### The benchmark's key

The benchmark area is weasel's `quantity.units` at `24267f500e`. Its ledger moved to newer code as it went, so only 9 of its
44 confirmed defects (D3 to D11) are certain to exist at that commit. The other 35 were checked by running each one's
scenario on that commit's code (2026-12-18). 28 exist there, for a key of 37:

    --key D2,D12,D13,D14,D15,D16,D17,D18,D20,D21,D22,D23,D24,D25,D26,D27,D29,D30,D31,D32,D33,D35,D39,D40,D41,D42,D44,D46

| Defect | What the code at `24267f500e` does |
|---|---|
| D2 | a 10 in bar in a scope offset by 1e16 measures 0 px |
| D12 | `toneAt` at -5 gives `#00000000` |
| D13 | `snapToStep(3.2, 1, -Infinity)` is NaN |
| D14 | the converted view writes `2.5cm` and parses it as NaN |
| D15 | the ledger's own example gives a clean `0.4`, but ArrowUp from `1.1 + 2.2` gives `3.4000000000000004` |
| D16, D24, D26, D27 | `1e3mm`, `5.ft`, `3/4in`, and `1,5cm` throw |
| D17 | `Infinityin` and `NaNin` |
| D18 | a 0.0625 in bar is labeled `0.063in` |
| D20 | with a pt-based system, a 500 cm bar is labeled `196.85in` |
| D21 | a size of 5 resolves to 110, offset included |
| D22 | 20,000 nested `neg` nodes overflow the stack |
| D23 | 0.1 degC converted to degC is `0.10000000000002274` |
| D25 | ArrowUp from 1e-21 by 1e-21 gives 0 |
| D29 | half the claim: `places: -1` throws a bare `RangeError`, but a fractional `places` is truncated, not NaN |
| D30 | a bar with room for 1.234567890126 px is 1.23456789013 px |
| D31 | 0.3 over `[0.1, 0.5]` takes the first stop, not the one at 0.5 |
| D32 | a 10 degC length measures 283.15 K |
| D33 | `snapToStep(10.5, 1, 1e-15)` is `11.000000000000002` |
| D35 | a node that is its own `left` is still being read after a million steps |
| D39, D42 | no tone at infinity over `[0, Infinity]`, nor at 50 over `[-Infinity, 100]` |
| D40 | `1e308 / (1e308 * 10)`, written out in digits, is 0 |
| D41 | ArrowDown from 10.5 past an endless max of 10 gives 9.5, not 10 |
| D44 | the same amount is red in one unit and blue in the reversed one |
| D46 | `snapToStep(1e308, 0.1)` is Infinity |

Seven are left out:

| Defect | Why |
|---|---|
| D1 | returns 0, not the NaN claimed: D25's loss of places, in `snapToStep` |
| D34 | exponents are not read at all, spaced or not, which is D16 |
| D36 | `1E3` is never read as a power of ten |
| D37 | writes `1e+210px`, as it should |
| D38 | the long denominator is rejected, as it should be |
| D43 | `″` is an unknown unit here, which is D5 |
| D45 | `/min` cannot be read at all, which is D10 |

## Subareas

**Built** (planned 2026-11-28, Mike's go): the cut, the arms and scour's
reading of them (`src/scourAreas.mjs`), the ledger split (`src/scourSplit.mjs`), on for weasel since 2026-11-28, and the
dashboard's nested cells and `scour arms`, the experiment's read and prior (2026-11-29). Scour cuts an area over a target size into subareas, and while
the best target is unknown, each area's target comes from one of several arms, so ordinary delves measure the size
that finds the most per dollar.

**Scour only.** `scourAreasAt(cfg, root, commit)` runs `partitionAt`, then cuts each area over its target. Scour's
callers of `partitionAt` (`requireAreaFilesAt` in `ledger.mjs`, `scourRun.mjs`, `saturationList.mjs`) switch to it.
Rounds keep `partitionAt`, so the partition and weasel's parity are untouched.

| | |
|---|---|
| Id | `core.canvas.part1_2`, part 2 of that area (Mike, 2026-11-28: `_`, safe in paths, refs and URLs, and in no area id, so it always means a part), unless the rename table gives it a name ("Names"); its fix batches `core.canvas.part1_2~b1`, its branches `scour36-core.canvas.part1_2-b1` |
| Cut | the area's files in path order, into the fewest runs of at most about the target's lines, as even as the files allow (each file goes to the run its middle line falls in); an area within `saturate.subareas.tolerance` (1.25) times its target is left whole, so a fix that adds a few lines does not cut it in two (Mike, 2026-12-02) |
| Computed | at the commit where a part first starts a ledger, then pinned in `<state>/scour/cuts.json` (`src/scourCuts.mjs`): no later commit, a fix's included, moves files between parts. A file new to the area joins the part holding the file before it in path order; a deleted one leaves its part, and an emptied part keeps its number but is no area: no queue lists it and no delve, fix or guided run starts on it, as on any area holding no files at `main` (Mike, 2026-12-07) (Mike, 2026-11-29: no recutting during fixes; a recut, if any, belongs later in the pipeline, and none exists yet) |
| Fix, landing | unchanged: a subarea is an area to both; landed under `.skulkr/scour/<subarea>/` |
| Dashboard | `scour ls --json` lists `subareas`; the Scour map draws a split area as a frame of its parts, labeled `part N` (`dashboard/src/saturation/subareaMap.ts`), each part its own box. While the parent's own ledger is still live and no part has one, the map draws the parent as one cell until it splits, and a queue row naming a part leads to it (Mike, 2026-12-02). `scour ls --json`'s `areaLines` gives every area's lines, and the legend's `size: lines` sizes each cell by them in place of files (2026-11-29). `areaTargets` gives each area's arm target (null for a control); picking an area with no ledger shows what scour and rounds know of it — files, lines, target and cut, delve queue place, tier, and its partition area's rounds — with a Scour button (`UnscouredArea.tsx`, 2026-11-29). The ledger list nests parts under their parent |

**An already-delved area** splits its ledger when the first of its parts starts one (`startScourLedger`), or sooner: `skulkr scour split [parents…]` splits every delved parent none of whose parts has a ledger, skipping one a live process holds, and the delve drain does the same before each burst of delves it starts (once per burst since 2026-12-15, Mike: "there are no delves running despite there being more than a dozen items in the queue": the scans before every start took 25–65 s each; 2026-12-01; until then each part showed the whole parent's figures and the parent's Scour button sat disabled). The split: every part
without a ledger takes the parent's defects, open and closed alike (Mike, 2026-12-07: until then only open ones moved,
and a part showed none of what its parent's fix runs had fixed), whose `where` names one of its files, or, for a file that is gone, the part holding the file that took the code it
names (`src/scourSuccessors.mjs`, as a carry follows one), else the first part. Each is numbered afresh with no sightings, its parent's id and sightings under
`carried` (with any earlier carry's under `carried.from`), and the parent's passes are kept as the ledger's
`carried.occasions`. A carried defect closes as it closed where it was found, read through `carried`, never copied:
a fix run's verdict on it there (`fixStatusesFor`, marked `carried` on the shelf), a ruling on it there
(`rulingsOn`), or the registry's line for it there (`registryLinesOf`), unless the part has a word of its own on it.
In the registry a landed part's carried defect is the defect it was in its landed parent, one more sighting naming it
under `carried`, and it takes that defect's fix word where its own sighting has none (`defectGraph.mjs`,
`withFixWord`). The unseen estimate, the stop rule's gates and the chance a pass finds something
new read the carried passes ahead of the part's own, each carried defect sighted where the parent saw it
(`withInherited` in `saturation.mjs`). The stop rule's pass limits (`minPasses`, `max`) count the carried passes since
the parent's code last moved (`carried.after`) beside the part's own until the part's code moves, so a part is as far
along as its parent was (Mike, 2026-12-07). `scour arms` counts the part's own passes alone (Mike, 2026-11-29); the
next defect's price does too from the part's second pass, and before it reads the carried passes, each one's cost
scaled to the part's size by `lines^0.32` (the arms' first read, below; the parent's `carried.lines`, kept since 2026-12-11),
so a fresh part is priced, and shown saturated, as its parent was (Mike, 2026-12-11). The dashboard shows a carried defect as "seen in 2
of 16 passes (2 before the split)". The parent's
place in the fix queue goes to the parts carrying an open defect, and its ledger is set aside to `<area>.<commit>`, so
nothing fixes or delves it again: the fix queue reads past one and `fix add`, `fix run` and `bump --fix` refuse it
(2026-12-01). It stays for pricing, delve history and landing. The registry reads a part's ledger as its partition area's.

**The experiment.** Each area's arm comes from a hash of its id and is recorded as the ledger's `target`; an area under
its arm's target is not cut. At the plan, the 238 scour areas had a median of 2.0k lines (25% under 1.2k, 25% over
3.4k, 146 over 1.5k).

| Arm | Target |
|---|---|
| A | 1,000 lines |
| B | 1,600 lines |
| C | 2,600 lines |
| D | unsplit (control) |

- Outcome per area, per 1,000 lines: distinct defects by the time the stop rule holds and dollars to get there, and,
  for an early read, new defects in the first 3 passes.
- Prior, at no model cost: findings and dollars per pass fitted on area lines (`a · lines^b`) over the first three
  Claude passes of every ledger, predicted at each arm's target and at the control's median size.
- `skulkr scour arms [--json]` prints both. A ledger counts for the arm its `target` names; one from before the arms
  counts for its area's arm (`armOf`) while that area is still whole, so the control fills from old ledgers too.
- **First read (2026-11-29, 251 passes):** findings per pass barely grow with size (`1.44 · lines^0.08`: 2.6 at 1,000
  lines, 2.8 at 2,600) while a pass's cost does (`0.097 · lines^0.32`: $0.91 against $1.24), so the prior favors
  1,000 lines: 2.83 findings per dollar against 2.25 at 2,600. It counts findings, not distinct defects; a small area
  runs out of defects sooner, which only the arms' delves to the stop rule measure.
- Ends when the arms' defects-per-dollar curves separate or each holds about 15 areas; the best arm becomes the
  default target and arms stop being assigned.

### Carry

A recut can move a ledger's files to an unrelated area, not only into its own parts (2026-12-06: 41 of weasel's 505
ledgers listed files another area held). `skulkr scour carry [areas…]` (`src/scourCarry.mjs`) moves each such ledger's
defects, open and closed, to the area that holds their file now; `scour split` still handles a delved parent's own parts, and a
carry leaves a parent and its parts alone until the split has run.

- **What moves:** each defect whose `where` names a moved file, open or closed (Mike, 2026-12-07), numbered after the
  receiver's highest, with no sightings of its own and its donor's id and sightings under `carried`, as a split carries
  one; it closes in the receiver as it closed in the donor ("Subareas"), and counts in the receiver's estimates as an
  open carried defect does.
- **A carried defect in the wrong area** follows its file (Mike, 2026-12-14): one an earlier split or carry put where
  its `where` names a file another area holds (a split's first-part fallback, a retiring donor's leftovers, a later
  recut), or a gone file whose code another area holds, followed from the commit the defect was found at. The
  reviewer's own findings in another area's file stay where they were found.
- **A file that is gone** counts as moved to the files that took its code (`src/scourSuccessors.mjs`): the commit that
  deleted it renamed it, or split it into files that commit added, or added lines to, sharing at least three of its
  lines (imports aside, which a split copies into every part). A defect naming it goes to the area holding the part
  that declares its `where`'s symbol, else the part holding its line and the lines around it, else the part sharing the most.
- **A receiver with no ledger** gets one, even with nothing open to carry, holding its main donor's passes as
  `carried.occasions` (the donor that moved it the most files, more passes on a tie). Only that donor's defects are
  sighted on those passes; another donor's count from the receiver's own. A file a donor still lists after giving it away
  belongs to the live ledger that also lists it and carries its defects or passes, so a later move hands that ledger's
  passes on, not the old donor's (`skulkr@0bcb6d3`).
- **A donor whose area is gone or empty retires:** set aside to `<area>.<commit>` as a split sets a parent aside, its
  other defects to the area that took most of its files, its fix-queue place to the receivers that took open
  defects. A donor that stays keeps its moved defects, each marked `movedTo` and closed, so its estimate is unchanged,
  and keeps its fix-queue place, the receivers that took open defects from it queued right after it (Mike, 2026-12-08).
- **Rulings and history follow:** a carried defect with no ruling of its own stands under its donor's last ruling on
  it (`rulingsOn`), as a split part's now does. Each carry adds a `split` line with `moved: true` to `history.jsonl`,
  and the dashboard's Cycles for a receiver include its main donor's delves and fix runs.
- **When:** by hand, before each burst of delves the delve drain starts, and when an area's first ledger starts. A ledger a live
  process holds is skipped, as split skips one.
- **What earlier splits and carries left behind:** `skulkr scour carry --closed` (`src/scourCarryClosed.mjs`) brings
  each set-aside donor's defects that no ledger holds as carried from it to the live ledger of the area holding its
  file now (else the one holding most of its files), as a carry does, and is safe to run again. A donor is the
  set-aside ledger of a `split` line in `history.jsonl` (the `-<ms>` directory beside the line's end where a clash gave
  it one), or one another ledger names under `carried`; a fresh delve's set-aside ledger is neither. A receiver
  another process holds is skipped, and an area with no live ledger is reported and left alone.

## Names

A scour area's name is its id (Mike reversed the 2026-12-02 ruling on 2026-12-05: names are ids). An area's computed
id is its partition area's, `_<n>` added for a part; the rename table, `.skulkr/scour/names.json` (computed id → id,
committed), gives it another, and that one is its id everywhere: ledgers, queues, bumps, branches, logs, guide output,
rulings and the dashboard (`src/scourIds.mjs`). The computed id stays an internal key: pinned cuts and tier rules keep
it, so rounds, which read the partition alone, are untouched.

| | |
|---|---|
| Set | `skulkr scour name <area> <name>`, or `--clear` to go back to the computed id; `scour name --file <path>` renames every `<area> <name>` line of a list, all or none; `scour name` alone lists the table. The table and the area's moved ledgers are committed together, and its state moves with it, refused while anything live holds scour's state. A name is one word of letters, digits, `.`, `_` and `-`, refused where it is or was an area's id, a scour command's word or a defect id, or ends as a derived id does (`_<n>`, `-b<n>`, `.<commit>`) |
| Former ids | every id an area had stays readable, as `record.dir` reads `formerDirs`: a computed id the table renames, and a name renamed again or cleared (`.skulkr/scour/former-ids.json`, old → new). Command words, rulings, committed fix records, and `Defect: <area> D3` trailers of hand fixes and guided runs resolve through them. An id an area has at `main` is never a former one, so a partition that comes to make an id an area gave up gives it to the new area, and `scour name` drops such an entry when it next writes the file `scour ls --json` serves them as `formerIds`: the Scour page follows a link or pick by an old id to the area, and keeps an area scour still has picked whatever the map calls its cell (2026-12-23) |
| Drift | a name sits on a computed id, and a path-order cut of a growing directory shifts which files that id holds. `scour rename` lists, as `drift`, each name whose area keeps under half the files it held when the name was set, with the areas holding them now (2026-12-07). Name those areas anew rather than moving the old name onto them: its rulings and `Defect:` trailers resolve to the area they were written about |
| Registry ids | a scour defect's `d-` id is a hash of its ledger's key, `<area>@<commit>`. A moved ledger keeps the id it first landed under as `firstArea`, and the registry hashes that, so no `d-` id changes; its sightings name the ledger by its id now |
| Clash | a name another area has since come to have as its computed id (a recut that made a partition area of it) does not apply: that area keeps the id, and `scour rename` names the clash and refuses until the name changes. Ids differing only in case clash too, and `scour name` refuses such a name, since a ledger's directory is named by its id and on a case-insensitive disk the two share one: weasel's `ui.components.transport` (`part10_2`, named 2026-12-02) and `ui.components.Transport` delved one ledger from 2026-12-05 to 2026-12-19 (Mike, 2026-12-19) |
| Rename | `skulkr scour rename` lists every move the table asks for: state ledger directories (set-aside ones too), area logs, fix runs' per-batch directories, the area-keyed state JSON, and landed ledgers. `--apply` makes them, the record's part in one commit with the registry written again, and freezes into the table the names scour used to give by default (a partition directory whose two or more chunks are each cut has its parts numbered in one run, `diagram_1 … diagram_n`). It refuses only while live work would see its own files moved or rewritten: a held ledger (paused or not) or an open guided run whose directory or ledger the rename moves or rewrites, or a drain or a landing while it rewrites the state directory's own files (Mike, 2026-12-14: work on other areas never blocks it). Every other scour command refuses while moves are pending |
| Dashboard | shows ids, which are names; `<AreaName>` points the map at an area on hover |

## Decided

- A defect sighted again after its fix landed is a recurrence in principle, but not tracked as one: the History chart
  grays those sightings, and a fix's tests are what guard it (Mike, 2026-12-01: "a lot of effort for something that
  hopefully won't happen again").
- The workflow is called **scour**: it both searches an area thoroughly and scrubs it clean. `skulkr scour` is the
  command, `saturate` and `sat` its aliases; "saturated" still names the stop rule's condition (2026-11-25).
- Scour runs as stages that each run on their own: delve, fold, triage, fix (2026-11-25; first drafted as scan and sort).
- The search stage is **delve**: review after review over `main` as it stands, digging until the stop rule holds;
  `skulkr scour delve <area>`, so the command never says "scour scan" (2026-11-25; first named trawl).
- **ask** is agents reviewing other agents' work: a fixer's `question` verdicts and declined defects go to a
  reviewing agent, not a person. Anything that needs a person is pulled out of the pipeline and logged (2026-11-25).
- A defect only a scour found is not handed to a round's fixers until triage and fix exist (2026-11-25).
- A fix run lands its verified batches on `main` itself, through the batch, gate and merge rounds use, by default; an
  option hands them to the repository's own batching instead, marked ready and left unmerged (2026-11-27).
- Collect's verb is **fold**: sightings fold into defects; `skulkr scour fold <area>` reruns it after the matcher
  changes (2026-11-25).
- The names on disk follow: `saturation/` becomes `scour/` in the state directory and in `.skulkr/`, with the old path
  still read, as `record.dir` reads `formerDirs`; weasel's landed ledgers move with it (2026-11-25). Built 2026-11-25
  (`src/scourPaths.mjs`).
- **fix is its own process, not a round.** It has its own triage, batches and record, and never takes a round number
  or enters the rounds' history. Only the landing is shared: verify, batch with conflict repair, gate and capstone with
  blame, and the fast-forward of `main` move out of the round code into a library both call (2026-11-25).
- **The fix plan is transient**: a query over the registry, computed when a fix run starts; holding a defect back is
  a status on its registry line. A way to dump a plan to a file for editing may come later if it proves needed
  (2026-11-25).
- **Triage checks nothing with a model.** It ranks from the registry and from what changed since the ledger's commit;
  the fixer, which reads the code at `HEAD` anyway, finds defects already gone with its `not a defect` verdict. Fix
  runs report that verdict's rate, and a check before fixing is added only if the rate shows fixers spending real
  money on vanished defects (2026-11-25).
- **What triage knows about a defect comes from the agent that found it.** A delve's reviewer records it with the
  finding, the ledger and registry keep it, and the plan reads only that; nothing goes back to the code to learn it
  (2026-11-25).
- **ask's rulings route back into the pipeline**: "fix it" returns the defect to triage, "not a defect" sends it to
  close; what needs a person leaves the pipeline, logged and listed on the Scour page as "needs you" (2026-11-25).
- **A finding carries what triage needs**, written by the reviewer that found it (2026-11-25), a first set expected to
  grow:

  | Field | The reviewer writes | Triage uses it for |
  |---|---|---|
  | `scenario` | the triggering input or state and what happens, as today; the ledger and registry now keep it | the fixer's starting point |
  | `fix` | the files a fix would touch, where they differ from `where` | batching: fixes touching the same files go to one fixer; batches sharing no files run in parallel |
  | `size` | `line`, `function` or `design` | `design` goes to ask, not a fixer; the rest size the batches |
  | `cause` | a short phrase for the root cause, when seen | grouping one cause's defects for one fixer, across files |
  | `confidence` | `sure` or `likely` | ordering, `likely` later; the `not a defect` rate is tracked against it |

  A defect sighted more than once takes the highest severity, the union of `fix` files, the largest size, and its
  first sighting's scenario. Built 2026-11-25 (`src/triageFields.mjs`, `briefs/scourTriage.md`).

## Open

- **Refolding a ledger from scratch** after the matcher changes. It would renumber the ledger's defects, and the
  registry's ids for scour defects are built from those numbers, so a refold of a landed ledger would orphan every
  registry line that has a status. Not built; it needs a way to carry ids across, or to refold only unlanded ledgers.
