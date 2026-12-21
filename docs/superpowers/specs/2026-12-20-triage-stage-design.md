# The triage stage: rulings and shared causes, as a queue of its own (2026-12-20)

Second of two pieces; builds on [one agent slot per stage](2026-12-20-agent-slots-design.md), where `triage` is a stage
of kind `read`.

## Why

Two steps that need a judgment between delve and fix are done by hand today, through the `skulkr-rule` skill:

- **Ask.** A fix run's `question` verdicts and the design-sized defects the fix plan sets aside wait for a ruling
  (`skulkr scour rule`). docs/scour.md's Stages table planned this as automatic ("an agent's ruling on each … what
  needs a person leaves the pipeline, logged"); it was never built.
- **Symptoms.** A reviewer records one defect at a time, with the cause it saw from there, so defects one wrong design
  makes arrive as separate local causes and a fixer patches each. Of weasel's 354 queued defects read by hand on
  2026-12-20, about a quarter were of that kind. `skulkr scour symptoms` lists them; a session rules them.

Mike, 2026-12-20: "find a way to work this into the regular flow so it doesn't have to be explicitly run every time …
just make it a separate new stage in the pipeline … tie it to specific models/prompts just like the other steps"; he
chose a queue of its own between delve and fix over a step inside each fix run ("we can always consolidate them later");
then "let's merge this step with the question-answering step and call it triage." The existing batching step called
triage becomes **plan** (he agreed: "ok").

## Goals

- A **triage** stage: one model job per area that rules its questions and set-aside defects, and reads its unread
  queued defects for shared causes, unattended.
- Built as other stages are: its slot `agents.triage`, brief `briefs/triage.md`, `budget.triage`, models and effort
  per harness, a log, its cost on `usage.jsonl`.
- Its own queue, cut, drain and lanes (`scourCut.mjs` "Queues"): `skulkr scour triage run|ls|drain`.
- Its output is what a session's rulings already are: lines in `rulings.jsonl`, and read marks.

## Non-goals

- Advancing the pipeline from inside the app. Mike: "ideally we won't have the situation we have now where there's so
  much manual interaction needed between stages. but let's not worry about that just yet." So the drain is started
  like every other drain, for now.
- The fix drain waiting on triage (see "Fix does not wait").
- Reading across areas: one job, one area. A cause that spans areas goes to Mike's list.
- Removing the by-hand path: `scour rule` and `scour symptoms … --read` keep working, and the skill keeps them.

## Anti-goals

- A ruling the code does not bear out. The job opens the code and confirms before ruling; its `why` is a fixer's
  direction, or the reason a defect closes.
- A product or API call made without Mike: those go to the ask list, unruled.
- A new hand-off that can stall the pipeline: nothing waits on triage.

## Approaches considered

1. **A step inside each fix run.** No new queue, always fresh; but fix waits on it, and questions arise after fix runs,
   so it could not rule them before the next run anyway.
2. **A queue of its own (chosen, Mike).** Takes an area whenever it has questions or unread defects, before or after its
   fix runs; reads can go stale before a fix run.
3. **A detached read after landings, as `causesDue.mjs` starts `skulkr causes`.** Rejected: `askModel.mjs`'s model has no
   tools, so it cannot open the code, and nobody could see or steer it.

## Design

### Names

- The new stage is `triage`. Its module is `src/scourTriageStage.mjs`, its brief `briefs/triage.md`.
- The batching step becomes **plan**: docs/scour.md's Stages row and its mentions, and `src/scourTriage.mjs` renamed
  `src/scourPlan.mjs` (it already exports `fixPlanFor`, `fixPlanLines`), its importers updated.
- The reviewer's per-finding fields keep the name triage (`triageFields.mjs`, `defect.triage`, `briefs/scourTriage.md`):
  they are what this stage reads.
- `scourSymptoms.mjs` stays, as the unread list the stage takes.

### What an area holds for triage

- **Awaiting a ruling:** what bare `scour rule <area>` lists today (`heldIn(ledger, shelf)`): `question` verdicts and
  design-sized defects the plan sets aside to ask.
- **Unread:** `unreadSymptomsIn(cfg, root, [area])`: open, no ruling, no read mark.
- **Settled for the queue:** ids on the ask list, and ids a reply left out (an `attempted` mark). These stay unruled and
  unread for a person, but the drain does not take the area again for them alone, so it never pays twice for the same
  set.

Read marks are keyed `<area>@<ledger commit>`, the frozen `commit`; a delve's or fix run's move to `main` changes only
`reviewAt` (`scourMove.mjs`), so marks survive both. Only a new ledger (a split's part, a carry's fresh receiver,
`--fresh`) is read again. New defects a delve adds are unread and queue the area anew.

### The job: `skulkr scour triage <area>`

1. Takes the area's awaiting and unread ids. None: says so, exits 0.
2. Holds the ledger (`withLedgerHeld`, `about: { does: 'triage' }`), so the page shows it live and no delve or fix run
   starts on it meanwhile.
3. Checks out a worktree at `main`'s tip for the job to read.
4. Fills `briefs/triage.md` with the area, its files, each awaiting defect (claim, where, the fixer's reason) and each
   unread one (`symptomLines`: claim, where, cause, scenario, recurs). Runs `agents.triage` as a local job, budget
   `budget.triage` (default $3, *my call*).
5. Reads one JSON object from the reply:

   ```json
   { "rulings": [ { "ids": ["D3", "D7"], "ruling": "fix", "why": "…" },
                  { "ids": ["D5"], "ruling": "dismiss", "why": "…" },
                  { "ids": ["D8"], "ruling": "fixed", "why": "…", "in": "<sha>" } ],
     "ask":     [ { "ids": ["D12"], "why": "changes public API: …" } ],
     "read":    ["D1", "D2", "D4"] }
   ```

   A shared cause is a `fix` ruling over its symptoms with the cause in `why`. `read` may hold only unread ids.
6. Validates: every id was handed in, appears once, and `fixed` names a commit that exists. Ids left out get the
   `attempted` mark. A reply that does not parse records nothing and fails the job.
7. Records through `scourRulings.mjs`'s writer (one commit of `rulings.jsonl`, as `scour rule` makes); marks `read` ids
   through `markSymptomsRead`; puts `ask` entries on `<state>/scour/triage-ask.json`.
8. `filed` is not the job's to give: filing means writing the project's to-do list, so a cause too big for a fix run goes
   to `ask` with what to file (*my call*; a later change can let it file).
9. Logs `skulkr:` lines, ending `triage <area>: N rulings (F fix, D dismiss, X fixed) over M defects, K read, J to ask`,
   and a `kind: 'triage'` line on `history.jsonl`.

### The brief

The skill's "Rule on scour questions" steps 1–2 and "Read the queue for symptoms" steps 1–4, as instructions: read the
whole list first; open the code before deciding; the four symptom patterns; name the one place that answers for every
case and check `git log` that nobody tried and rejected it; most recorded causes are not symptoms; product, API and
user-visible calls go to `ask`; reply with the JSON object. The skill keeps the by-hand path and points at the stage.

### The queue

- `QUEUE_KINDS` (`scourCut.mjs`, `scourQueueWords.mjs`) gains `triage`.
- Like the split queue, it holds every area that qualifies, with no `add`/`drop`: each area not off that holds an
  awaiting or unread id not settled for the queue, those on the fix queue first in its order, then the rest by priority.
- `skulkr scour triage run [areas…]` sets the cut and starts the drain (`triage-drain.log`); `triage ls` prints the queue;
  `triage drain [--lanes N]` is the drain. A bare area word is the job (`scour triage <area>`), as `scour fix <area>` is.
- The drain is `drainCut`: while fewer jobs are live than its lanes, it takes the first area above the cut no scour holds
  and starts `scour triage <area>` detached, logging to `<state>/scour/triage-<area>.log`. A job that dies before its
  lease puts its area back at the head of the cut; a second in a row stops the drain, as the delve drain does.
- Lanes: `triage` in `limits.json`, default 1 (`saturate.triageLanes`); `skulkr scour lanes --triage N`.
- `jams.mjs` reads it with the other kinds.
- `scour symptoms` with no `--read` and bare `scour rule` end by pointing at `scour triage ls`.

### Fix does not wait

*My call, stated to Mike and not objected to:* the fix drain does not wait for triage. An area triage reached before its
fix run goes to the fixer with its rulings and directions; one it has not reached is fixed as today. Waiting would stall
the fix queue whenever nobody started this drain, the kind of hand-off Mike wants fewer of. `fix ls` and its JSON carry
each row's untriaged count, so the page can show it. A `fix` ruling already queues its area (`queueRuledToFix`).

### The page

A Triage tab in the queue pane beside Delve, Fix and Split, drawn through `QueueFrame.tsx`: live jobs, then queued rows
with the cut; each row its area, awaiting count, unread count. Shown, like Split, only while an area waits or the drain
runs. A live job is a card as a delve's is. History shows each `triage` line (rulings, read, ask, cost). The ask list
shows where "needs you" was planned in the Stages table.

### Parity

A new stage: with its drain never started, weasel's runs are as before, except the plan rename (no behavior). CLAUDE.md's
parity list gets an entry for the triage stage when it ships.

### Docs

docs/scour.md: Stages gains triage and renames the old row plan; "The flow"; "Rulings" and "Symptoms" rewritten around the
stage; README's command list; the `skulkr-rule` skill.

## Left to the builder

- The worktree: a spare from `treePool.mjs` or `git worktree add --detach`.
- Whether the job hands each unread defect its open siblings' ids for context, or the whole open list.
- Tests: reply validation, recording, queue membership and settling, the drain's pick, `QUEUE_KINDS` parsing, the
  `scourTriage.mjs` → `scourPlan.mjs` rename.
