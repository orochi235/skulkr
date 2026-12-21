# The Questions page: answering scour's questions from the dashboard

Mike, 2026-12-18 (TODO P1): a place "listing active questions in various states" that "lets you answer them inline or
outsource them to an agent". 2026-12-21: "i want to remove the cli from the normal flow in most cases, so i can browse
and answer queued questions right from the app"; picked a page of its own over a modal or rule buttons in place: "a,
but i might want it in a modal later".

## Intent

Ruling on a question is the step of the scour loop that still needs a terminal: `skulkr scour rule` to list what waits,
then `skulkr scour rule <area> <ids…> <ruling> --why …` per answer, or `scour triage <area>` to hand an area to the triage
agent. The page makes that a browse-and-answer loop in the app. The CLI stays for unusual work (renames, carries, a
ruling the page cannot express); nothing it does today is removed.

## Goals

- Every question waiting on a person, for the tenant shown, in one list: a fix run's `question` verdict and a
  design-sized defect the fix plan set aside (what bare `scour rule` lists, `heldIdsIn` in `src/scourRulings.mjs`), and
  what triage put on its ask list (`<state>/scour/triage-ask.json`, `TriageAsk`).
- Read one with what deciding it takes: its claim, `where`, the fixer's words or triage's reason, its area, and the
  cited code.
- Answer it there: `fix` with a direction, `dismiss`, `filed` with where it is tracked, or `fixed` with the commit, each
  with a reason. The ruling is the same record `scour rule` writes, committed the same way.
- Or send it to triage: queue its area for the triage stage and start the drain, as `scour triage run <area>` does.
- After answering, the next question is selected, so a pile clears without reaching for the mouse each time.
- A question has a URL, so a session (or Mike) can link to it.

## Non-goals

- Changing what a ruling means, how triage rules, or what the fix plan does with a ruling.
- Questions across tenants at once: the dashboard shows one tenant at a time, and so does the page.
- Undoing a ruling from the page. A ruling is a line in a committed file; a wrong one is answered by ruling again (the
  last line on a defect stands).
- Writing the project's to-do entry for a `filed` ruling. The page records where it is filed; the entry itself is
  written as today.

## Anti-goals

- The page deriving a defect's state on its own. Since the one fix model (2026-12-10) the page reads served states;
  which defects are held, and why, comes from the server, as `heldIdsIn` decides it.
- A ruling that shows as recorded before its commit is made. The page waits for the POST to answer, and on failure shows
  the CLI's error and keeps the answer typed.
- A layout welded to the page. The panel may move into a modal later (Mike), so it is a component that takes its
  tenant and selection as props and knows nothing of the page around it.

## Approaches

- **A. A Questions page** (picked). A fourth page in the header's switch, the header's open-questions count linking to
  it. A resizable list beside a detail pane with room for code, its own URL per question.
- B. A modal over whatever page is shown. Never leaves where you were, but cramped once code shows, and no URL.
- C. Rule buttons on the question rows that exist (the defect tables, the Triage tab's ask list). Least new UI, but no
  browsing: questions stay scattered by area.

A was picked because browsing is the point and reading code beside a question takes room. B stays possible: the panel
is built to be hosted by either.

## Design

### What is served

`scour ls --json` (what the Scour page already reads) gains, per tenant, a `questions` list, built on the server so the
page derives no state: one entry per defect waiting on a person, `{ area, id, claim, where, kind, fixer, run, ask }`.

- **Which defects:** every defect whose served state is `question` (`defectState.mjs`, which also counts a registry
  line whose status is `question`), plus every id on triage's ask list (`askListIn`) that no ruling stands on, held or
  not, since triage may ask about an unread defect. `heldIdsIn` and `defectState` disagree today (the registry case);
  the list follows `defectState`, and `heldIdsIn` is brought into line with it so bare `scour rule` lists the same set.
- **The header's open-questions stat counts this list**, so the count and the page agree (my call: three counts that
  disagree is the bug the reviewer found, and the list is what a person can act on).
- `kind`: `question` (a fix run asked), `design-sized` (the plan set it aside), `registry`, or `asked` (only on the
  ask list). `run` the fix run that asked, as a number: `heldIdsIn` returns it apart rather than inside its `why`
  string. `fixer` the fixer's words, where it gave any. `ask` the ask's `{ why, date }` where triage asked.

A defect is listed once. Its state word: "triage asked" where `ask` is set; "with triage" while a triage job holds its
area (`TriageQueueRow.held === 'triage'`; `held` names fix and delve holders too); otherwise "waiting".

### What it writes

Two POST routes on the dashboard server, beside `pin`, `bump` and `tier` (`dashboard/server/plugin.ts`, `tenantArgs`):

- `POST /api/t/<tenant>/rule?area=<a>&id=<D…>&ruling=<fix|dismiss|filed|fixed>&why=<text>[&in=<where>]` runs
  `skulkr scour rule <a> <ids…> <ruling> --why <text> [--in <where>]` in the tenant's root, and answers once it returns,
  with the CLI's error on failure. Validation is the CLI's (`ruleGroups` checks every group before writing); the route
  checks only shape (an area id, ids like `D12`, a known ruling), as the other routes do.
- Send to triage reuses the existing `POST /api/t/<tenant>/run?queue=triage&id=…` route, sending the triage cut as it
  stands plus the area: `scour triage run` sets the cut to exactly the areas named, so one area alone would drop the rest.

The rule route answers once `scour rule` returns, and rebuilds the ledgers in the background, as `tier` does (a rebuild
can wait half a minute behind another). The page drops the ruled rows itself on success, since the commit is made by
then, and takes the rebuilt list when it arrives.

### The page

`#<tenant>/questions[/<area>/<id>]`. Header: the switch shows "Questions" after Scour; the Scour page's
open-questions stat links to it. A `fixed` ruling's `in` stays free text, as the CLI takes it (2026-12-21, building:
217 of weasel's 467 `fixed` rulings name "weasel <sha>", and windease's name a spec's path, so a check for a commit on
`main` would refuse how rulings are recorded).

    ┌ Questions (12) ─────────────┬──────────────────────────────────────────────┐
    │ ▾ core.store            3   │ core.store D14 · question (fix run 311)      │
    │   D14 question        ◀     │ claim: setOwn accepts a frozen record and…   │
    │   D19 design-sized          │ where: packages/core/src/store.ts:212        │
    │   D22 triage asked          │ fixer: "Widening the type breaks the three…" │
    │ ▾ ui.components.Dial    1   │ ┌ store.ts ─────────────────────────────┐   │
    │   D3  with triage …         │ │ 210  export function setOwn(…)         │   │
    │                             │ └────────────────────────────────────────┘   │
    │                             │ ( fix ) ( dismiss ) ( filed ) ( fixed )      │
    │                             │ why: [______________________________]        │
    │                             │ [Rule]                  [Send to triage]     │
    └─────────────────────────────┴──────────────────────────────────────────────┘

- **List** (resizable, as every panel is): grouped by area in the fix queue's order, then by priority; each row its id,
  its state word, and the start of its claim. Areas fold.
- **Detail**: the fields above, then the cited code through the area-files view the Scour page already has
  (`dashboard/src/areaFiles/`, `WhereRefs`). Then the answer: a ruling picked, a reason (required), and for `filed` and
  `fixed` the `in` field. Rule records it; Send to triage queues its area. A question "with triage" shows its job's
  start and offers neither. A "triage asked" one offers Rule only: triage marks what it asked as read, so sending it
  back would not reach it again (`settledIdsOf`), and it asked because the call is a person's.
- **Keys**: up and down move through the list; `f`, `d`, `l`, `x` pick a ruling and focus the reason; ⌘↩ rules. After a
  ruling the next row is selected.
- **Several at once**: rows can be multi-selected within one area and ruled together (one `scour rule` call, one
  commit), since one reason often answers sibling questions.
- **Empty**: "Nothing waits on you", with what triage holds, if anything.

The panel is `QuestionsPanel({ tenant, selection, onSelect })`; the page is a thin host that maps the hash to its props.

### Shared checkout

`scour rule` commits the rulings file alone (`git commit --only`) in the tenant's checkout, retrying on another git's
lock, so a ruling from the page lands beside other sessions' work there as the CLI's does.

## Left to the builder

- Where `questions` is assembled (in `scour ls --json`'s command or a helper beside `heldIdsIn`), and its tests.
- The components' file layout under `dashboard/src/questions/`, and reuse of the queue lists' row styling.
- The state words' colors: take the question tone the header uses (`tone: 'asked'`) for waiting, and the Triage tab's
  for triage's states, rather than new ones (TODO: "a question is teal, pink, or `--wzl-warning` by place").
- Retiring the TODO P1 entry, and the triage P2 entry's ask-list point, in the change that finishes this.
