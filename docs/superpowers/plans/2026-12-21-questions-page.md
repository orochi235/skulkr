# The Questions Page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A dashboard page that lists every scour question waiting on a person and lets them rule on it, or send its
area to triage, without the CLI.

**Architecture:** The server builds the question list once (`src/scourQuestions.mjs`) from the served ledger list and
triage's ask list, and serves it in `scour ls --json`; bare `scour rule` prints the same list. The dashboard server
gains a `rule` POST route that runs `skulkr scour rule`; Send to triage reuses the `run?queue=triage` route. The page is
a thin host (`#<tenant>/questions/<area>/<id>`) around `QuestionsPanel`, which takes its data and selection as props so
a modal can host it later.

**Tech Stack:** Node ESM `.mjs` (no build), vitest; the dashboard is Vite + React + TypeScript on `@weasel-js/ui`.

**Spec:** `docs/superpowers/specs/2026-12-21-questions-page-design.md`

## Global Constraints

- The page derives no defect state: which defects are questions, and their kind, come from the served `questions` list.
- A ruling never shows as recorded before `scour rule`'s commit returns; on failure the CLI's error shows and the typed
  answer stays.
- `QuestionsPanel` reads nothing from the URL hash or page: tenant, data, selection, and `onSelect` are props.
- Every panel is resizable (Mike's standing rule): the list/detail seam uses `ResizeHandle` with a viewer pref, as
  `FilesSplit` does.
- The rulings file is committed by `scour rule` only (`ruleGroups`): the server writes no git itself.
- Tests: one file at a time here (`npx vitest run --maxWorkers=1 <file>`, from `dashboard/` for dashboard files); two or
  more go to the fleet (`onto do --kind test …`, after committing). Stage by file, never a directory.
- Oxford comma in all copy.

## Review Focus

- A ruling POSTed while the listing is mid-rebuild: the next poll may still list the ruled defect. The page keeps a
  set of ids ruled this session and hides them until a listing arrives that no longer has them (Task 5).
- A `why` holding quotes, newlines, or a leading `-`: it goes to the CLI as one argv element after `--why`, never read
  as a flag (Task 3).
- Triage asked about an id on a ledger since moved to a new commit: `askListIn` already drops asks whose ledger commit
  changed, so it does not list (Task 1).
- The same defect both held and asked: listed once, its kind from the fix run, `ask` attached (Task 1).
- Two questions multi-selected across areas: Rule refuses, since one `scour rule` call takes one area (Task 5).

---

### Task 1: The question list, served and printed

**Files:**
- Create: `src/scourQuestions.mjs`
- Modify: `src/saturate.mjs` (the `ls --json` line ~465 adds `questions`; bare `rule` ~404-417 prints `questionLines`)
- Test: `src/scourQuestions.test.ts`; update `src/scourRulings.test.ts` where it pins bare `scour rule`'s output

**Interfaces:**
- Produces: `questionsIn(list, asks) => Question[]`, `questionLines(questions) => string[]`, where
  `Question = { area, id, claim, where, kind: 'question'|'design-sized'|'registry'|'asked', run: number|null,
  fixer: string|null, ask: { why: string, date: string } | null }`. `list` is `ledgerListOf`'s; `asks` is `askListIn`'s.
  Served as `questions` on `scour ls --json`.

- [ ] **Step 1: Write the failing tests** in `src/scourQuestions.test.ts`, on hand-built listed ledgers
  (`{ id, area, defects: [{ id, claim, where, registry? }], fix: { statuses, ask }, states }`):
  - `lists a fix run's question with its run and the fixer's words`: status `{ status: 'question', run: 311, why: 'w' }`,
    state `question` → `{ kind: 'question', run: 311, fixer: 'w', ask: null }`.
  - `lists a design-sized defect the plan set aside`: id in `fix.ask`, no `ruled` → `kind: 'design-sized'`, `run: null`.
  - `lists a registry question`: `defects[i].registry.status === 'question'`, state `question` → `kind: 'registry'`.
  - `lists an unread defect triage asked about, with the ask`: state `open`, ask `{ area, ids: ['D7'], why: 'api', date }`
    → `{ kind: 'asked', ask: { why: 'api', date } }`.
  - `leaves out an asked defect a ruling stands on, or one closed`: `statuses.D7.ruled` set → absent; state `closed` → absent.
  - `lists a defect both held and asked once, its kind the held one's, the ask attached`.
  - `skips set-aside ledgers` (`id !== area`).
  - `orders by area as listed, then by defect number` (`D2` before `D10`).
  - `questionLines` prints `<area>` then `  <id>  <kind>[ (fix run N)]: <claim>`, `    where: …`, `    fixer: …`,
    `    triage asked: <why>`; `['nothing awaits a ruling']` for none.
- [ ] **Step 2: Run** `npx vitest run --maxWorkers=1 src/scourQuestions.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** `questionsIn` and `questionLines` in `src/scourQuestions.mjs`. Inclusion: `states[id].state ===
  'question'`, or asked with state `open`/`question` and no `statuses[id]?.ruled`. Kind precedence: fix-run question,
  then design-sized, then registry, then asked.
- [ ] **Step 4: Run** the test. Expected: PASS.
- [ ] **Step 5: Wire it.** `ls --json` adds `questions: questionsIn(list, askListIn(cfg))`. Bare `scour rule` prints
  `questionLines(questionsIn(ledgerListOf(cfg, root, runs), askListIn(cfg)))`, then the unread-symptoms line and
  `TRIAGE_POINTER` as now; its separate `askLines` print goes, since asks are in the list. Update the bare-rule
  expectation in `src/scourRulings.test.ts` (grep `nothing awaits a ruling`). Run that file. Expected: PASS.
- [ ] **Step 6: Typecheck** `npm run typecheck`. Expected: clean.
- [ ] **Step 7: Commit** `src/scourQuestions.mjs src/scourQuestions.test.ts src/saturate.mjs src/scourRulings.test.ts`:
  "scour questions: one list of what waits on a person, served and printed".

### Task 2: A `fixed` ruling's commit checked on `main`

**Files:**
- Modify: `src/scourRulings.mjs` (add `mainCommitOf`), `src/scourTriageStage.mjs:164-170` (use it), `src/saturate.mjs`
  (`rule` branch: resolve `--in` for `fixed` before `ruleDefects`)
- Test: `src/scourRulings.test.ts`

**Interfaces:**
- Produces: `mainCommitOf(cfg, git, rev) => string | null`, the full sha of `rev` where it is a commit `cfg.git.main`
  holds, else null (the body is `resolveCommit`'s from `scourTriageStage.mjs`, moved).

- [ ] **Step 1: Write the failing tests** in a temp git repo (as the file's other git tests do): `mainCommitOf` answers
  the full sha for a short sha on `main`; null for a commit on another branch only; null for `nope`. And `scour rule a
  D1 fixed --why x --in nope` throws `fixed --in nope is no commit on main`, writing nothing; with a short sha on `main`
  the ruling's `in` is the full sha.
- [ ] **Step 2: Run** `npx vitest run --maxWorkers=1 src/scourRulings.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `mainCommitOf`; the triage stage's `resolveCommit` becomes `(rev) => mainCommitOf(cfg, git,
  rev)`; the `rule` branch resolves `args.in` for `fixed` and throws the message above on null.
- [ ] **Step 4: Run** `src/scourRulings.test.ts`, then `src/scourTriageStage.test.ts`. Expected: PASS each.
- [ ] **Step 5: Commit** the three sources and the test: "scour rule: a fixed ruling names a commit on main".

### Task 3: The `rule` route

**Files:**
- Modify: `dashboard/server/plugin.ts` (`tenantArgs` gains `'rule'`; the POST method list; a `rule` branch beside `tier`)
- Test: `dashboard/server/plugin.test.ts`

**Interfaces:**
- Produces: `POST /api/t/<tenant>/rule?area=<a>&id=<D…>[&id=…]&ruling=<fix|dismiss|filed|fixed>&why=<text>[&in=<where>]`
  answering `{"ok":true}` once `scour rule` returns; 400 with the reason on a bad shape; the CLI's error on its failure.
  `tenantArgs(list, t, 'rule', [area, ...ids, ruling, '--why', why, ...(in ? ['--in', in] : [])])` →
  `['saturate', ...pick, 'rule', ...those]`.

- [ ] **Step 1: Write the failing tests**, in the style of the `tier` test (`plugin.test.ts` ~182):
  `rules on defects by POST, answering once the CLI returns` (asserts the args passed, including `--why` and `--in`),
  `refuses a GET` (405), and 400s for: no area, an area starting `-`, an id not `/^D\d+$/`, no id, an unknown ruling,
  an empty `why`, `filed` or `fixed` without `in`. `passes a why that starts with - or holds a newline as one argument`.
- [ ] **Step 2: Run** `cd dashboard && npx vitest run --maxWorkers=1 server/plugin.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Answer after `run(…)`; rebuild the listing in the background as `tier` does (`void
  saturationOf(…).rebuild().catch(() => {})`).
- [ ] **Step 4: Run** the test. Expected: PASS. `npm run typecheck` in `dashboard/`. Expected: clean.
- [ ] **Step 5: Commit**: "dashboard: a rule route, scour rule by POST".

### Task 4: The page's data, address, and switch entry

**Files:**
- Modify: `dashboard/src/saturation/saturation.types.ts` (add `ScourQuestion`), `dashboard/src/saturation/useSaturation.ts`
  (read `questions`, `[]` from an older service), `dashboard/src/hash.ts` (`PageView` gains `'questions'`; `HashState`
  gains `question?: string | null`), `dashboard/src/pageView.tsx` (`PAGES`: Scour, Questions, Dredge, Audits),
  `dashboard/src/Pages.tsx`, `dashboard/src/saturation/HeaderStats.tsx` (count `questions.length`; the stat links to the page)
- Create: `dashboard/src/questions/QuestionsPage.tsx` (a stub showing the count, filled by Task 5)
- Test: `dashboard/src/hash.test.ts`, `dashboard/src/saturation/HeaderStats.test.tsx`

**Interfaces:**
- Produces: `ScourQuestion` (Task 1's `Question` in TS, readonly); `ready` state's `questions: readonly ScourQuestion[]`;
  `readHash('#weasel/questions/core.store/D14')` → `{ view: 'questions', area: 'core.store', question: 'D14' }`;
  `hashFor` the inverse, `#weasel/questions` with neither.

- [ ] **Step 1: Write the failing tests**: hash round trips for `#weasel/questions`, `…/questions/core.store`,
  `…/questions/core.store/D14`, and an area id with a dot and a slash-free encode; `headerStatsOf` takes `questions`
  from the served list's length; the questions stat renders as a link to `#<tenant>/questions`.
- [ ] **Step 2: Run** each test file. Expected: FAIL.
- [ ] **Step 3: Implement**; the header aggregator takes the served list (`ledgers`' `counts.questions` no longer read
  for this stat).
- [ ] **Step 4: Run** each test file, then `npm run typecheck` in `dashboard/`. Expected: PASS, clean.
- [ ] **Step 5: Commit**: "dashboard: the Questions page's address, data, and header link".

### Task 5: `QuestionsPanel`, browsing and answering

**Files:**
- Create: `dashboard/src/questions/questionsModel.ts` (pure), `dashboard/src/questions/QuestionsPanel.tsx`,
  `dashboard/src/questions/QuestionDetail.tsx`, `dashboard/src/questions/RuleForm.tsx`,
  `dashboard/src/questions/Questions.module.css`; fill `QuestionsPage.tsx`
- Test: `dashboard/src/questions/questionsModel.test.ts`, `dashboard/src/questions/QuestionsPanel.test.tsx`

**Interfaces:**
- Consumes: Task 4's `ScourQuestion`, `TriageQueueRow`, `TriageAsk`, the `fixQueue` order and `tiers`; Task 3's route.
- Produces:
  - `groupQuestions(questions, fixQueueIds, priorityOf) => { area, questions }[]`: areas in fix-queue order, then by
    priority, then by id.
  - `stateWordOf(q, triageQueue) => 'triage asked' | 'with triage' | 'waiting'` (`with triage` only where the area's row
    has `held === 'triage'`).
  - `nextAfter(groups, ruledIds) => { area, id } | null`: the first unruled question after the last ruled one, wrapping
    to the first.
  - `QuestionsPanel({ tenant, questions, triageQueue, triageCut, fixQueue, tiers, selection, onSelect })`, where
    `selection = { area, ids: string[] } | null`.

- [ ] **Step 1: Write the failing model tests** for each function above, with the exact orders and words.
- [ ] **Step 2: Run** `questionsModel.test.ts`. Expected: FAIL. **Step 3:** implement. **Step 4:** run. Expected: PASS.
- [ ] **Step 5: Write the failing panel tests** (testing-library, `fetch` stubbed):
  - lists areas and rows; a row shows id, state word, and the claim's start; clicking selects it (`onSelect`).
  - the detail shows claim, `where` through `WhereRefs`, `fixer`, the ask's why, and the run.
  - Rule is disabled until a ruling and a non-empty reason are given, and for `filed`/`fixed` an `in`.
  - Rule POSTs the Task 3 URL, then selects `nextAfter`, and hides the ruled ids until a `questions` prop arrives without them.
  - a failed POST shows the response text and keeps the typed reason.
  - Send to triage POSTs `run?queue=triage` with the current cut's ids plus the area; absent on a `triage asked` row and
    on a `with triage` one.
  - ⇧/⌘-click selects several in one area; a click in another area starts a new selection; Rule with several sends one
    POST with every id.
  - keys: ↑/↓ move, `f` `d` `l` `x` pick fix, dismiss, filed, fixed and focus the reason, ⌘↩ rules.
  - empty: "Nothing waits on you", and how many areas triage holds when any.
- [ ] **Step 6: Run** `QuestionsPanel.test.tsx`. Expected: FAIL.
- [ ] **Step 7: Implement.** The list/detail seam is a `ResizeHandle` with a `useViewerPref('questions.list', 320,
  readSize)` width, as `FilesSplit`. The detail wraps itself in `FilesSplit({ id: area })` for the area's files. Colors:
  the header's `asked` tone for waiting, the Triage tab's for the triage words. `QuestionsPage` maps the hash to
  `selection` and `onSelect` to `hashFor`, replacing history (not pushing) as selection moves.
- [ ] **Step 8: Run** `QuestionsPanel.test.tsx`; `npm run typecheck` in `dashboard/`. Expected: PASS, clean.
- [ ] **Step 9: Look at it** in the running dashboard (http://localhost:5214, `#weasel/questions`) with the browser
  tools: list, detail, a resize, the empty state. Rule nothing on a real tenant while checking.
- [ ] **Step 10: Commit** the new files: "dashboard: the Questions page, browse and answer scour's questions".

### Task 6: Docs, TODO, and the suite

**Files:**
- Modify: `docs/scour.md` ("Rulings": the page as the usual place, the CLI kept; "Triage": its asks answered there),
  `dashboard/README.md` (the page and its routes), `docs/TODO.md` (retire the P1 "resolve questions" entry and the
  triage P2's ask-list point; file: triage's `awaiting` still uses `heldIdsIn`, so a registry `question` is listed on
  the page but never handed to triage), `docs/HANDOFF.md` (nothing in flight from this, so no section)
- [ ] **Step 1:** Edit the docs.
- [ ] **Step 2:** Commit, then run the touched test files on the fleet: `onto do --kind test --task skulkr-questions
  --about "Questions page" --expect 4m -- npx vitest run --maxWorkers=2 src/scourQuestions.test.ts src/scourRulings.test.ts
  src/scourTriageStage.test.ts`, and the dashboard's: `… -- npm --prefix dashboard test`. Expected: green.
- [ ] **Step 3:** Commit any fixes the run calls for.
