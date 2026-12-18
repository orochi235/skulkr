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

## Dashboard changes of 2026-12-18: committed, the run cards not yet seen

Mike, in order: "can we add a \"lifetime\" (found) number to the top row of widgets?", then "oh, i wanted lifetime defects in
the active job widgets' title bar, not the topbar"; "can we move the pass number/model name to the left of the ticking
clock?"; "let's move the account badge over to that side as well"; "swap the position of the last two things we moved".
So a live run's title bar ends: account badge, pass pill, clock; and reads `N found lifetime` after its size.

- **Seen live and good:** the Where column, the Stop gates axis, and the raised map's room at the top. The suite and types
  pass on studio at 4832c43. The header's closed count now counts a carried defect once (`src/scourTotals.mjs`).
- **Next:** look at a live run's title bar at `http://localhost:5214/#windease/scour`. The lifetime shows once the page
  serves a listing made since 0a395b4 (`totals` without `found`). The load here stalls local browsers; what worked: a
  playwright script on studio in `/tmp/skulkr-pw`, through `ssh -R 5214:localhost:5214 studio.local`.
- **Found, not looked into:** the dev server's `saturate ls --json` ran for minutes (windease's about 7, weasel's over 10)
  while the same command by hand took 12 s. The page shows old figures meanwhile.
- **Unpushed:** `git log --oneline @{u}..HEAD`. His "yes" to pushing covered the earlier commits, which fixed the portfolio
  demo (live, checked). Ask before pushing these; a push touching `dashboard/` redeploys the demo.
- **Unsight:** `react.container`'s 30 late sightings wait on its live delve. Once free: `skulkr scour unsight react.container
  --tenant windease`, then retire its TODO entry.

## Defect patterns (2026-12-18): a P1 to-do, not started

Mike: "we want to start compiling a list of patterns that show up and start using them to tailor a list of things to look
for, either at the beginning of a pipeline for a project or during it. add a p1 todo for that". It is the first entry in
`docs/TODO.md`, with its sources. He asked only for the to-do; design it with him before building.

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
