# Local-model scan Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `skulkr scour scan <area>` has a model on LM Studio list possible bugs, scores them against a landed ledger, and has Claude try to disprove each.

**Architecture:** A scan reads the area from git, sends it to LM Studio over HTTP, and merges the passes in plain code. Its optional Claude jobs (score, verify, prove) go through the existing runner, dispatch, and ledger matcher, with `cfg.state` pointed at the scan's own directory so no ledger can be touched.

**Tech Stack:** Node ESM `.mjs`, no build, no new dependency (`node:http`/`node:https`); vitest tests in `.test.ts`.

**Spec:** `docs/superpowers/specs/2026-12-17-local-model-scan-design.md`

## Global Constraints

- Every default lives in `src/config.mjs`; no other file holds a project-specific value.
- `lmstudio` defaults: `baseUrl` `http://localhost:1234/v1`, `model` unset, `bundleTokens` 32000, `passes` 3, `concurrency` 1, `timeoutMin` 20. Env `SKULKR_BASE_URL` and `SKULKR_MODEL` override the first two.
- `budget.scanVerify` is 3 and `budget.scanProve` is 5, each one attempt only, so a benchmark costs at most $14.
- A scan never writes under `<state>/scour/` or in the project. Results go to `<state>/scan/<area>/<stamp>/`.
- Nothing changes for a project that never runs `scour scan`.
- With no flags a scan starts no Claude job.
- Oxford comma in all text. Comments say what the code does now.
- Run one test file here: `npx vitest run --maxWorkers=1 <file>`. Two or more files go to the fleet after committing: `onto do --kind test --task skulkr-scan --about "local-model scan" --expect 3m -- npx vitest run --maxWorkers=2 <files>`.
- End each commit message with the session's attribution lines.
- Work in a worktree from `main`: the main checkout holds another session's uncommitted edits to `README.md`, `docs/scour.md`, and `src/saturate.mjs`, which Task 5 also changes. Never stage, stash, or reset those.

## Review Focus

1. LM Studio cuts an over-long prompt silently instead of failing: the pass must be reported as a context overflow, not read as a clean review (Task 2).
2. The model puts its thinking inside the reply as `<think>…</think>`, with draft findings in it: drafts must not become leads (Task 2).
3. The model finds nothing: the scan succeeds with zero leads, and `--score` and `--verify` start no job (Tasks 5 and 6).
4. One file is bigger than the whole token budget: it is sent alone, without context, and the log says so (Task 3).
5. LM Studio quits halfway through a scan: finished passes are kept and reported, and the rest are counted as failed (Task 5).

## File Structure

| File | Holds |
|---|---|
| `src/answerKey.mjs` | moved from `scripts/reviewTrialKey.mjs`: which defects a landed ledger proves at its own commit, and scoring a match |
| `src/lmstudio.mjs` | the HTTP client and its errors |
| `src/scanBundle.mjs` | an area's files and context as prompt text within a token budget |
| `src/scanLeads.mjs` | citation checks and merging passes |
| `src/scanJudge.mjs` | the Claude jobs: score, verify, prove |
| `src/scourScan.mjs` | the command: runs the stages and writes results |
| `src/scanReport.mjs` | `report.md`'s text |
| `briefs/scan.md`, `briefs/scanVerify.md`, `briefs/scanProve.md` | the prompts |

---

### Task 1: An answer key that follows a ledger's moves

`candidatesUnder` assumes every pass reviewed the ledger's first commit. Spot fixes, fix runs, and drifts move it, so on weasel 331 of 591 landed ledgers get a wrong key (2026-12-17); `quantity.units` reads 42 defects where 9 are certain.

**Files:**
- Move: `scripts/reviewTrialKey.mjs` → `src/answerKey.mjs`
- Modify: imports in `scripts/reviewTrial.mjs`, `scripts/reviewTrialJudge.mjs`, and anything else `grep -rn reviewTrialKey scripts src` finds
- Test: `src/answerKey.test.ts`

**Interfaces:**
- Consumes: `occasionCommitOf(ledger, n)` from `src/scourFixedHere.mjs`.
- Produces: `keyIdsOf(ledger, classes: Map<id, class>): string[]`; `candidatesUnder`, `isMature`, `spread`, and `scoreOf` unchanged in signature.

- [ ] **Step 1: Write the failing test.** A ledger at commit `a` with `spotFixes: [{ after: 2, from: 'a', to: 'b' }]`, occasions 1–4 (3 carries `reviewed: 'a'`), and defects D1–D5 first seen at 1, 2, 3, 4, and never (`firstOccasion: null, sightings: []`), all `confirmed`, plus D6 first seen at 1 and `dismissed`:

```ts
it('keys only confirmed defects first seen by a pass over the ledger\'s own commit', () => {
  expect(keyIdsOf(ledger, classes)).toEqual(['D1', 'D2', 'D3']);
});
```

- [ ] **Step 2: Run it.** `npx vitest run --maxWorkers=1 src/answerKey.test.ts` fails: no such module.
- [ ] **Step 3: Move the file with `git mv` and add `keyIdsOf`.** An occasion's commit is its `reviewed`, else `occasionCommitOf(ledger, n)`. A defect with no sighting is not keyed. `candidatesUnder` calls it.
- [ ] **Step 4: Run it.** PASS. `node scripts/reviewTrial.mjs --tenant weasel --ledgers quantity.units --dry` prints `key of 9 of 46 defects`.
- [ ] **Step 5: File a TODO** in `docs/TODO.md` (P2): earlier review trials' recall was graded on the old key, so their figures are low; closes when their summaries are recomputed from the kept JSONL or marked.
- [ ] **Step 6: Commit** `key a review trial on the defects its commit really held`.

### Task 2: Settings and the LM Studio client

**Files:**
- Modify: `src/config.mjs` (`DEFAULTS.lmstudio`, `budget`, `briefs` gains `scan`, `scanVerify`, and `scanProve`; `resolveConfig` applies the env overrides)
- Create: `src/lmstudio.mjs`
- Test: `src/lmstudio.test.ts`, `test/config.test.ts`

**Interfaces:**
- Produces:
  - `class LmStudioError extends Error { kind: 'down' | 'model' | 'timeout' | 'context' | 'http' }`
  - `listModels(lm): Promise<string[]>`, `lm` being `cfg.lmstudio`
  - `requireModel(lm): Promise<void>`
  - `complete(lm, prompt: string): Promise<{ text, promptTokens, outputTokens, seconds }>`

- [ ] **Step 1: Write the failing config tests.** `resolveConfig({}, { env: {} }).lmstudio` equals the defaults above; `env: { SKULKR_BASE_URL: 'http://teitou:1234/v1', SKULKR_MODEL: 'm' }` overrides a config that sets both; an empty-string variable overrides nothing.
- [ ] **Step 2: Write the failing client tests** against a real `http.createServer` on port 0, one per line:
  - joins streamed `delta.content` chunks, including one split mid-line and mid-UTF-8 character, and reads `usage` from the last event
  - leaves out `delta.reasoning_content`, and cuts `<think>## draft</think>` out of the content; an unclosed `<think>` leaves empty text
  - sends `{ model, messages: [{ role: 'user', content: prompt }], stream: true, stream_options: { include_usage: true } }` and no `tools`
  - a refused connection is `down`, its message naming the base URL and saying to start LM Studio's server
  - `requireModel` with no `model` set, or one `GET /models` does not list, is `model`, its message listing the ids offered
  - an error body matching `/not loaded|no models? loaded|failed to load/i` is `model`
  - an error body, or an `error` event in a 200 stream, matching `/context/i` is `context`
  - `finish_reason: 'length'` is `context`
  - `usage.prompt_tokens` below `prompt.length / 6` is `context`, its message saying the prompt was cut
  - a server that never answers is `timeout` once `timeoutMin` passes (test with 0.001), and its socket is closed
  - a connection dropped mid-stream is `down`
- [ ] **Step 3: Run both files** one at a time. FAIL.
- [ ] **Step 4: Implement.** Use `node:http`/`node:https` requests with one overall timer, since `fetch` has its own five-minute limits that a long think passes.
- [ ] **Step 5: Run both files.** PASS.
- [ ] **Step 6: Commit** `add an LM Studio client and its settings`.

### Task 3: Bundles

**Files:**
- Create: `src/scanBundle.mjs`
- Test: `src/scanBundle.test.ts` (scratch repositories as `src/scourTestKit.ts` makes them)

**Interfaces:**
- Consumes: `textsIn(root, specs)` (`src/gitTexts.mjs`), `importsAt` and `groupByImports` (`src/partitionGroups.mjs`), `isTestPath` (`src/verify.mjs`).
- Produces:
  - `tokensOf(text): number`, which is `Math.ceil(text.length / 3.5)`
  - `bundlesOf(root, { commit, files, bundleTokens, say }): { files: string[], context: string[], dropped: string[], text: string, tokens: number }[]`

- [ ] **Step 1: Write the failing tests:**
  - files are read at `commit`, not from the checkout
  - each area file appears as `### \`path\`` followed by lines numbered from 1 (`12| code`)
  - a direct import and a direct importer outside the area appear under `## Context only: report nothing here`; a file two imports away does not
  - when context does not fit, source is kept before tests and smaller before larger, and `say` gets `scan: left out of the context: <path> (<n> tokens)` for each file dropped
  - an area over the budget becomes several bundles that together hold every area file exactly once, with importing files kept together where they fit
  - a file over the budget alone is a bundle of its own with no context, and `say` gets `scan: <path> is <n> tokens, over the bundle budget of <m>; sent alone`
  - a bare import of a workspace package is named once in `say` and not followed
- [ ] **Step 2: Run.** FAIL.
- [ ] **Step 3: Implement.** Importers are sought among every tracked file matching `/\.[cm]?[jt]sx?$/` at `commit`. Cut with `groupByImports(files, { maxFiles: Infinity, maxLines: bundleTokens }, tokensOfFile, imports)`.
- [ ] **Step 4: Run.** PASS.
- [ ] **Step 5: Commit** `bundle an area and its neighbors for a local model`.

### Task 4: Leads

**Files:**
- Create: `src/scanLeads.mjs`
- Test: `src/scanLeads.test.ts`

**Interfaces:**
- Consumes: `parseFindings` and `severityOf` (`src/findings.mjs`), `resolvedFile` (`src/scourTriage.mjs`).
- Produces:
  - `type Finding = { claim, where, body, severity, file, line }`
  - `checkedFindings(text, { files, linesOf }): { kept: Finding[], dropped: { claim, where, why }[] }`, `linesOf(file): number`
  - `mergeLeads(passes: { pass: number, findings: Finding[] }[]): Lead[]`, `Lead = Finding & { id: 'L1'…, passes: number[], claims: string[] }`

- [ ] **Step 1: Write the failing tests for `checkedFindings`.** Kept: `src/a.ts:12 (f)`, a `src/a.ts:12-20` range (line 12), and a tail that names one area file. Dropped, with `why`: a file outside the area (`cites no file of the area`), no line number (`cites no line`), and a line past the end (`src/a.ts has 40 lines, not 90`).
- [ ] **Step 2: Write the failing tests for `mergeLeads`:**
  - the same file, lines 10 apart, and reworded claims (`parseUnit throws on an empty string` and `an empty string makes parseUnit throw`) merge, with `passes: [1, 2]` and both claims kept
  - lines 11 apart, different files, or unrelated claims on one line stay apart
  - two findings of one pass never merge
  - ids run `L1`… by file, then line; the merged lead keeps the highest severity and the longest body
- [ ] **Step 3: Run.** FAIL.
- [ ] **Step 4: Implement.** Claims match when their shared words are at least 0.4 of the shorter claim's. Words are lowercased, split on non-word characters and camel case, over two letters, and not in a short stop list. The 0.4 and the 10 lines are named constants, to be tuned on the first real replies.
- [ ] **Step 5: Run.** PASS.
- [ ] **Step 6: Commit** `check a scan's citations and merge its passes into leads`.

### Task 5: `skulkr scour scan`

**Files:**
- Create: `src/scourScan.mjs`, `src/scanReport.mjs`, `briefs/scan.md`
- Modify: `src/saturate.mjs` (usage, flags, `first === 'scan'`), `README.md` (a row in Scour's command table, the `lmstudio` settings), `docs/scour.md` (a "Scan" section), `CLAUDE.md` (Layout)
- Test: `src/scourScan.test.ts`, `test/briefs.test.ts`

**Interfaces:**
- Consumes: Tasks 2–4; `requireScourAreaAt` (`src/scourAreas.mjs`), `freezeCommitOf` (`src/ledger.mjs`), `fill` and `projectVars` (`src/brief.mjs`), `reviewText` and `isFinished` (`src/findings.mjs`).
- Produces: `scourScan(cfg, runner, root, id, args, say): Promise<{ dir, commit, files, bundles, leads, dropped, failures, seconds, outputTokens, score?, verdicts? }>`; `args` gains `score`, `verify`, `prove`, and `key`; `scanReport(result): string`.

- [ ] **Step 1: Write `briefs/scan.md`.** It carries `briefs/reviewer.md`'s "What counts" section word for word, `{{project}}`, `{{rules}}`, and the output format (`where: path:LINE`, `scenario`, `severity`, `confidence`, and the closing `<!-- done: N findings -->`). It says: judge only the area's files, the context is for understanding, every line starts with its number, and "Finding nothing is a good answer; a wrong finding costs more than a missed one." It asks for no tools and no file writes. Add `scan: []` to `FILLED` in `test/briefs.test.ts`.
- [ ] **Step 2: Write the failing tests,** with a mocked server and `project()` from the test kit:
  - 3 passes over one bundle send 3 requests and write `bundle-1.md`, `reply-1-1.md` to `reply-1-3.md`, `leads.json`, and `report.md` under `<state>/scan/src/<stamp>/`; the fake runner's `tasks` is empty; `<state>/scour/` does not exist
  - a reply with no `done` line is asked for once more, and a second such reply is a failure of kind `unfinished`
  - a 500 on one pass leaves the other passes' leads, with `failures` holding `{ bundle: 1, pass: 2, kind: 'http', message }`
  - a server that closes after the first pass gives that pass's leads and two `down` failures
  - a server not running, or a model not offered, throws before any bundle is sent
  - all replies finding nothing gives `leads: []` and a report saying `No leads.`
  - every pass failing exits with an error naming the first failure, its results directory kept
  - `concurrency: 2` never has three requests open
  - `--score`, `--verify`, `--prove`, or `--key` on another subcommand is refused; so is `--prove` without `--verify`, and `--key` without `--score`
- [ ] **Step 3: Run.** FAIL.
- [ ] **Step 4: Implement.** Write each reply as it arrives, so a stopped scan keeps its finished passes. Progress prints `scan <area>: pass 2/3, bundle 1/1: 4 findings, 1 dropped, 6.2 min, 41 tokens/s`. `say` also gets the estimated tokens beside the server's count.
- [ ] **Step 5: Run `src/scourScan.test.ts` and `test/briefs.test.ts`,** then `npm run typecheck`. PASS.
- [ ] **Step 6: Write the docs** named above.
- [ ] **Step 7: Commit** `add skulkr scour scan, a local model's leads on an area`.

### Task 6: Score, verify, and prove

**Files:**
- Create: `src/scanJudge.mjs`, `briefs/scanVerify.md`, `briefs/scanProve.md`
- Modify: `src/scourScan.mjs`, `src/scanReport.mjs`, `src/jobs.mjs` (`proveShell`), `README.md`, `docs/scour.md`
- Test: `src/scanJudge.test.ts`, `src/scourScan.test.ts`, `test/briefs.test.ts`

**Interfaces:**
- Consumes: `candidatesUnder` and `scoreOf` (`src/answerKey.mjs`), `createSaturateContext` and `matchReport` (`src/saturateJobs.mjs`), `dispatch`, `stageIn`, `reviewShell`, `preloadedFiles`, `firstJson`, `addWorktree`, `removeWorktree`, and `onStopSignal`. `scripts/reviewTrialJudge.mjs`'s `judge` is the pattern for a judging job.
- Produces:
  - `scoreLeads(ctx, area, candidate, leads): Promise<{ score, matchOfLead: Map<leadId, defectIds[] | 'new'>, costUsd }>`
  - `verifyLeads(ctx, area, leads): Promise<{ verdicts: Map<leadId, { verdict, why }>, costUsd, error? }>`, `verdict` being `'confirmed' | 'rejected' | 'unresolved'`
  - `proveLeads(ctx, area, leads): Promise<{ verdicts, costUsd, error? }>`
  - `proveShell(cfg, area, budgetUsd, leads: number): string`

- [ ] **Step 1: Write the briefs.**
  - `scanVerify.md`: the claims came from another reviewer and many are wrong; try to disprove each. `confirmed` only when the path from a real caller to the wrong result is traced in the code, `rejected` with what disproves it, and otherwise `unresolved` with what would settle it. It carries the reviewer's "What counts". Reply: `{"verdicts": [{"id": "L1", "verdict": "confirmed", "why": "…"}]}`.
  - `scanProve.md`: write the smallest test for each claim, commit it, and run the tests with `{{onFleetTests}}{{test}}`. `confirmed` when the test fails on the claimed behavior, with the failure line as `why`; otherwise `unresolved`. Never change non-test code. Same reply format.
- [ ] **Step 2: Write the failing tests,** with a fake runner that answers by task name:
  - `--score` grades against the landed ledger for the area at `--at`, or its landed ledger with the most passes; with `--score`, `--at` defaults to that ledger's commit and the files to its files
  - `--key D12,D13` adds those ids to the key; an id the ledger lacks is refused before anything is sent
  - no landed ledger is an error before anything is sent
  - the ledger under `.skulkr/scour/` and everything under `<state>/scour/` are byte-for-byte unchanged afterward
  - the verify prompt names neither a ledger id nor how many passes found a lead
  - the verify job is capped at `budget.scanVerify`, the prove job at `budget.scanProve`, and each runs once
  - a lead the reply leaves out, or gives an unknown verdict, is `unresolved`; a reply with no JSON leaves every lead `unresolved`, sets `error`, and keeps the scan's results
  - `--prove` sends only unresolved leads, and a `rejected` in its reply counts as `unresolved`
  - no leads: no Claude job starts for any flag
  - a job that shows metered usage stops the later jobs, with the reason in the report, unless `--metered`
- [ ] **Step 3: Run.** FAIL.
- [ ] **Step 4: Implement.** Use `{ ...cfg, state: dir }` for the context, with `limits.json` of `{ "review": 1, "agents": 1 }` in `dir`. Make the worktree `<prefix>-scan-<area>`, removed on exit and on a stop signal. `proveShell` is `fixShell` without the hand-back and verify.
- [ ] **Step 5: Extend the report.** It gives:
  - hits, misses (id and claim), defects found on later code, dismissed defects reported again, and leads the ledger lacks, split by verdict
  - hits and false alarms by how many passes found the lead
  - wall time, tokens a second, and failed passes
  - Claude's cost per confirmed lead, matching included (Task 7 sets it beside Codex's 7¢ by hand, since that figure is weasel's)

  Pin its text with one inline snapshot.
- [ ] **Step 6: Run `src/scanJudge.test.ts` and `npm run typecheck`,** then commit `score a scan against a ledger and have Claude disprove its leads`.
- [ ] **Step 7: Run `onto test`,** the whole suite on the fleet. PASS, or only failures `main` has too.

### Task 7: The benchmark

Needs the model loaded on teitou and Mike's go, since it spends up to $14.

- [x] **Step 1: Check the 35 uncertain defects** (D1, D2, and D12–D46 less the dismissed D19 and D28) by reading `quantity.units`' files at `24267f500e`, and write each verdict with its evidence to `docs/scour.md`'s Scan section. D1 and D2 came from the parent area, and their fixes land after this commit.
- [ ] **Step 2: Check the server.** `curl http://teitou:1234/v1/models` lists the model; record its exact id. Confirm a context of at least 64K, thinking on, and no fleet job on teitou.
- [ ] **Step 3: Scan only.** `SKULKR_BASE_URL=http://teitou:1234/v1 SKULKR_MODEL=<id> skulkr scour scan quantity.units --tenant weasel --at 24267f500e`. Read the replies and tune the merge constants. Costs nothing.
- [ ] **Step 4: Run it again** with `--score --key <ids from Step 1> --verify --prove`.
- [ ] **Step 5: Record the numbers** in `docs/scour.md`, report them to Mike, and stop. Filing leads in a ledger is a separate decision.

## Landing

Merge the worktree's branch into `main` once Task 6 passes. If the other session's edits to `README.md`, `docs/scour.md`, or `src/saturate.mjs` are still uncommitted, git refuses the merge: leave the branch, and tell Mike.
