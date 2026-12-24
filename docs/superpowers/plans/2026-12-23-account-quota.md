# Account quota implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans
> to implement this plan task by task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** no skulkr job starts on a Claude account near a limit, and none keeps running on one in overage.

**Architecture:** the progress filter every Claude job streams through reports the account's limits and stops the job in
overage. Readings and holds live in one machine-wide directory. `dispatch` asks that directory before every launch, and
the drains, the delve and fix loops, and session mode ask it before they start work. The CLI and dashboard only read and clear it.

**Tech stack:** Node 24 ESM (`.mjs` with JSDoc types), vitest, React and CSS modules in `dashboard/`.

**Spec:** [2026-12-23-account-quota-design.md](../specs/2026-12-23-account-quota-design.md)

## Global constraints

- Work in a git worktree, never in `~/src/skulkr` itself: live drains start each delve from that checkout's code.
- Thresholds default to 80 for both windows. A reading is recent for 15 minutes.
- A missing field is unknown, never zero, and never fails a job.
- `src/progress.mjs` is copied alone into each job's tree, so it imports nothing from this repository.
- The Codex agent is untouched: no gate, shown as `unknown`.
- No test reads this machine's real readings or spends quota. Every JSON write goes through `writeJson`.
- One test file at a time here: `npx vitest run --maxWorkers=1 <file>`. More than one, or a typecheck, goes through
  `onto do` after a commit (CLAUDE.md "Commands").
- US spelling. Commits end with the session's `Co-Authored-By` line.

## Review focus

1. A held run that is halted, or whose round passes its deadline, ends rather than waiting forever (Task 3).
2. The job probing for a reading dies: the jobs waiting on it go on instead of hanging (Task 3).
3. A hold cleared while the reading that placed it is still recent does not come straight back (Task 1).
4. A machine that sleeps through a 5-hour reset resumes at its next poll, since the wait compares clocks, not a timer (Task 3).
5. A job stopped for overage in the middle of a fix leaves nothing that is read as its answer (Task 3).

## Files

| File | Holds |
|---|---|
| `src/quota.mjs` (new) | Pure rules: a reading from an event or a status line file, merging, the decision |
| `src/quotaStore.mjs` (new) | The machine-wide files: readings, holds, clearances, thresholds, the probe |
| `src/quotaGate.mjs` (new) | Waiting until an account may run a job, and recording what a job reported |
| `src/quotaCommand.mjs` (new) | `skulkr quota` |
| `src/progress.mjs`, `src/agent/claude.mjs` | Reporting limits from the stream, and stopping in overage |
| `src/dispatch.mjs`, `src/jobs.mjs`, `src/askModel.mjs` | Asking before a launch, recording as it runs |
| `src/scourDelveCut.mjs`, `src/scourFixQueue.mjs`, `src/saturate.mjs`, `src/scourFix.mjs`, `src/scourSession.mjs` | Holding before work starts |
| `dashboard/src/QuotaBar.tsx`, `.module.css` (new), `Shell.tsx`, `dashboard/server/plugin.ts`, `dashboard/shared/routes.ts`, `dashboard/src/dataSource.ts` | The top bar |

---

### Task 1: The rules and the store

**Files:** create `src/quota.mjs`, `src/quotaStore.mjs`, `src/quota.test.ts`, `src/quotaStore.test.ts`; modify `test/agentsSetup.ts`.

**Produces:**

    // quota.mjs. A Window is { used: <percent>, resetsAt: <ms> }; a Reading { at: <ms>, fiveHour?, weekly?, overage?: boolean }.
    readingOfStatusLine(json) → Reading | null       // rate-limits.json: seconds and percentages
    mergeReadings(a, b, now) → Reading | null        // the newer `at` per window; a window past its reset is dropped
    holdsOf({ reading, hold, clearedUntil, limits, now }) → { kind: 'fiveHour' | 'weekly' | 'overage', until: ms | null }[]
    isRecent(reading, now) → boolean                 // within RECENT_MS, 15 minutes

    // quotaStore.mjs. `account` is { key, label, configDir, node }.
    quotaDir(env) → string | null                    // SKULKR_QUOTA, else ~/.local/state/skulkr/quota; null for `off`
    accountOf(cfg, node?) → account                  // key `<node>:<absolute config dir>`, `local` for this machine
    readAccount(account, now) → { reading, hold, clearedUntil, limits, holds, recent }
    recordReading(account, reading, now)             // merges, then places a weekly or overage hold it calls for
    clearHold(account, now)
    setLimits(account, { fiveHour?, weekly? })       // ~/.config/skulkr/quota.json, by label; 1 to 100
    knownAccounts(now) → account[]
    takeProbe(account, now) → (() => void) | null    // a release, or null while a live process holds it

- A 5-hour hold is worked out from the reading, never stored, so it ends at `resetsAt`. Weekly and overage holds are
  stored in a file of their own, so writing a reading never loses one.
- `clearHold` on a weekly hold stores `clearedUntil`, that window's `resetsAt`. On an overage hold it deletes the
  stored reading, so one job probes.
- `label` is `accountLabelFor(configDir)`, or `CLAUDE` where that is null, with ` @<node>` added off this machine.
- A probe is a file created with `wx` holding the pid. One whose process is gone, or that is older than 10 minutes, is taken over.
- `agentsSetup.ts` sets `SKULKR_QUOTA=off`, which turns the whole feature off. Quota tests set it to a temporary directory.
  With `SKULKR_QUOTA` set, the status line file is read from `<that dir>/statusline/<label>.json`, never from the real one.

- [ ] **Step 1: Write the failing tests.** `quota.test.ts`:
  - `reads the status line's file`: `{at:1798073726, rate_limits:{five_hour:{used_percentage:1,resets_at:1798090200}, seven_day:{used_percentage:1,resets_at:1798455600}}}`
    gives `at` 1798073726000, `fiveHour.used` 1, `weekly.resetsAt` 1798455600000, and `overage` undefined.
  - `a missing window is unknown, not zero`: only `seven_day` gives `fiveHour` undefined.
  - `the newer reading wins for each window`, and `drops a window past its reset`.
  - `holds at 80 and not at 79.9`, for each window; the 5-hour hold's `until` is its `resetsAt`, the weekly one's is null.
  - `holds for every limit crossed`: both windows at 85 and an overage hold gives three.

  `quotaStore.test.ts`:
  - `a weekly hold outlives the weekly reset until it is cleared`.
  - `a cleared weekly hold stays cleared until that window resets, then holds again at 80`.
  - `a cleared overage hold does not come back from the reading that placed it` (Review focus 3).
  - `overage holds even while a weekly clearance is in force`.
  - `one account's hold leaves another free`.
  - `an unreadable file reads as no reading`.
  - `takes over the probe of a process that is gone`, and `gives one probe to two callers`.
  - `a reading and a hold written by two processes both survive`: two child processes, 50 writes each, then both files parse.
- [ ] **Step 2: Run each file.** Expected: FAIL, module not found.
- [ ] **Step 3: Implement both modules to the interfaces above.**
- [ ] **Step 4: Run each file again.** Expected: PASS.
- [ ] **Step 5: Commit** `quota: an account's readings, holds and thresholds`.

### Task 2: What a job reports, and stopping it in overage

**Files:** modify `src/progress.mjs`, `src/agent/claude.mjs`, `src/agent/index.mjs`, `src/runner/local.mjs`; test
`src/progress.test.ts`, `src/agent/claude.test.ts`, `src/runner/local.test.ts`.

**Produces:**

- `quotaOf(event, now) → Reading | null` in `progress.mjs`, from a `rate_limit_event`'s `rate_limit_info`. `utilization` times
  100 is `used`, and `resetsAt` seconds become ms.
- The filter prints `skulkr: quota <Reading as JSON>` for each event, and keeps the latest in `.skulkr/out/quota.json`.
- Filter flags: `--plain`, which counts nothing, for jobs that have no progress today; `--pid <file>`; `--hold <file>`.
- `claude.line(cfg, role, { …, holdFile })` always streams through the filter. Its `perl` writes `$$` to
  `.skulkr/out/claude.pid` before `exec`, which keeps the pid.
- `claude.quota = true`. An agent without it is never gated.

Stopping: with `--pid`, on an event with `isUsingOverage: true`, the filter sends SIGTERM to the pid in that file, and SIGKILL
10 seconds later if it is still running. With `--hold` as well, it does the same when that file appears holding an overage hold, checked every 5
seconds, so jobs already running here stop when another job finds the overage. It then writes
`{"type":"result","subtype":"quota_overage","is_error":true}` as the result. With `cfg.quota.guard` false, `line` passes neither flag.

- [ ] **Step 1: Write the failing tests.**
  - `reads both windows from the stream`: the spec's recorded event gives 4, 1, and `overage` false.
  - `an event without unifiedWindows or isUsingOverage reports nothing and fails nothing`.
  - `stops the job when its stream turns to overage`: a shell script stands in for `claude`, prints an overage event, then sleeps
    60 seconds. The pipeline ends within 5 seconds with `subtype` `quota_overage`, and the script's pid is gone.
  - `stops when the hold file appears`, and `never stops without --pid`.
  - `--plain writes the same envelope --output-format json did`: `resultOf` gives the same reply, cost and tokens.
  - `a match job streams`: `claude.line` for `match` contains `stream-json` and `--plain`.
  - `a quota line is not a job's latest line`: `createProgressReader` leaves `now` alone.
- [ ] **Step 2: Run each file.** Expected: the new tests FAIL.
- [ ] **Step 3: Implement.** Update the recorded shell lines and snapshots that change, after reading each difference: only the
  stream, the filter and the pid may differ.
- [ ] **Step 4: Run each file.** Expected: PASS.
- [ ] **Step 5: Commit** `claude jobs report their account's limits, and stop in overage`.

### Task 3: Asking before every launch

**Files:** create `src/quotaGate.mjs`, `src/quotaGate.test.ts`; modify `src/dispatch.mjs`, `src/jobs.mjs`,
`src/saturateJobs.mjs`; test `src/dispatch.test.ts`.

**Consumes:** Task 1's store; Task 2's `skulkr: quota` line and `quota_overage` result.

**Produces:**

    waitForQuota(cfg, agent, { node?, say, label, until?, now?, pollMs = 30_000 }) → { go: boolean, release() }
    quotaHoldOf(cfg, agent, { node?, now? }) → string | null     // why it is held, for people, or null
    quotaLines(onReading) → Transform                             // passes a log through, reading its quota lines

- `waitForQuota` goes at once when `quotaDir()` is null, `cfg.quota.guard` is false, or the agent has no `quota`. With no recent
  reading it takes the probe and goes, or waits until a reading arrives or the probe ends. A probe that ends with no
  reading lets everyone go for 15 minutes. `until()` true ends the wait with `go: false`.
- It polls and compares `Date.now()` to `resetsAt`. It says once when it is held and once when it resumes:
  `<label>: held, PW is at 82% of its 5-hour limit; resumes 11:30pm`, or `…; waiting for \`skulkr quota resume PW\``.
- For a job the runner places itself, the node is not known yet: any node's hold under that config directory holds it.
- `dispatch` calls it before `ctx.acquire`, so a held job takes no slot. `until` is `ctx.stopped`, `ctx.halted`, or a passed
  `ctx.deadline`. With `go` false it answers `{ launched: false, held: true }`.
- `runUntilFree` pipes its log through `quotaLines`, so readings land while the job runs, on either runner.
- A `quota_overage` result is no answer: `dispatch` records the hold, removes what the job left in `spec.to`, takes back the launch,
  and goes back to waiting, as it does after a usage limit.
- Under `guardMetered`, a finished job that `meteredOf` calls metered places an overage hold and its pass still counts.

- [ ] **Step 1: Write the failing tests**, with a fake clock and runner:
  - `starts nothing while held, then starts after the 5-hour reset`.
  - `resumes at the next poll when the clock jumps past the reset` (Review focus 4).
  - `keeps a weekly hold past its reset until it is cleared`.
  - `a halt ends the wait`, and `a round's deadline ends the wait` (Review focus 1).
  - `three jobs with no reading start one, and the others start on its reading`.
  - `the others go on when the probe dies without a reading` (Review focus 2).
  - `a job stopped in overage is not counted, and leaves no fix.mbox, exit or result` (Review focus 5).
  - `Codex is never held`, `--metered is never held`, and `another account is not held`.
- [ ] **Step 2: Run each file.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run each file.** Expected: PASS.
- [ ] **Step 5: Commit** `dispatch: hold a job while its account is near a limit`.

### Task 4: The queues, loops, session mode and single questions

**Files:** modify `src/scourDelveCut.mjs`, `src/scourFixQueue.mjs`, `src/scourTriageQueue.mjs`, `src/saturate.mjs`, `src/scourFix.mjs`,
`src/scourSession.mjs`, `src/askModel.mjs`, `src/scourTriageStage.mjs`, `src/config.mjs`; test beside each.

**Consumes:** `quotaHoldOf`, `waitForQuota`.

- Each drain's `paused` is also true while `quotaHoldOf` names a hold for the agent and account its next item would use, so
  a drain waits with its cut full. An item whose sources are all Codex still starts.
- The delve and fix loops call `waitForQuota` after `waitWhilePaused`, with `isHalted` as `until`. `ctx.halted` is set for `dispatch`,
  and a `held` answer ends the run as `HALTED`.
- The delve loop no longer throws on `ctx.metered`: the hold is placed, and it waits before its next pass.
- `localScourConfigOf` sets `quota.guard` to `!metered`. `resolveConfig` defaults it to true.
- `scour next` prints `pause <area>: <why>` when the session's own account is held, after `meteredWhy` and before the pause check.
- `runStage` waits. `askModel` is synchronous, so it throws the reason instead. Both record `.skulkr/out/quota.json` afterward.

- [ ] **Step 1: Write the failing tests.**
  - `the delve drain starts nothing while its account is held, and keeps its cut`.
  - `a Codex delve starts while the Claude account is held`.
  - `a delve held before its next pass ends when halted, its passes kept`.
  - `a metered pass is kept and the delve waits`, replacing the test that expects a throw.
  - `scour next pauses on a held account, and hands the task out once it is cleared`.
  - `askModel refuses while held, naming skulkr quota resume`.
- [ ] **Step 2: Run each file.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run each file, then commit, then the whole suite with `onto test`.** Expected: PASS.
- [ ] **Step 5: Commit** any fixes as `scour: queues and runs hold on their account's quota`.

### Task 5: `skulkr quota`, and the docs

**Files:** create `src/quotaCommand.mjs`, `src/quotaCommand.test.ts`; modify `bin/skulkr.mjs`, `src/cliHelp.mjs`, `README.md`,
`docs/scour.md`, `CLAUDE.md`.

**Produces:** `quotaCommand(words, out, { now })`. `--json` prints
`{ accounts: [{ label, node, at, fiveHour, weekly, overage, limits, holds: [{ kind, until }] }] }`; a window is `{ used, resetsAt }` or null.

- Accounts: every one with a reading, a hold or a status line file, then `GPT` when the agents table uses Codex.
- `resume <account>` and `limit <account> [--5h N] [--week N]` take a label in any case. An unknown one is refused with the known ones listed.
- It needs no project config, like `skulkr agents`.

- [ ] **Step 1: Write the failing tests:** the spec's three-row listing with a fixed clock; `--json`'s shape; `resume` clearing
  each kind; `resume` with nothing held saying so; `limit PW --week 90` moving the hold; `limit` refusing 0, 101 and `abc`.
- [ ] **Step 2: Run it.** Expected: FAIL.
- [ ] **Step 3: Implement the command, its help, and its `bin` entry.**
- [ ] **Step 4: Run it.** Expected: PASS.
- [ ] **Step 5: Write the docs.** README gets a "Quota" section under "Agents", and corrected "Local mode" and "Never metered
  unasked" passages. `docs/scour.md` "Pausing" gets a line. CLAUDE.md gets the new files, `SKULKR_QUOTA`, and one parity line: with no
  limit near, jobs start as before, except that jobs with no recent reading wait for the first one's.
- [ ] **Step 6: Commit** `skulkr quota: list accounts, clear a hold, set a threshold`.

### Task 6: The dashboard

**Files:** create `dashboard/src/QuotaBar.tsx`, `QuotaBar.module.css`, `QuotaBar.test.tsx`; modify `dashboard/src/Shell.tsx`,
`Shell.module.css`, `dataSource.ts`, `dashboard/shared/routes.ts`, `dashboard/server/plugin.ts`, `plugin.test.ts`, and the live run
card in `dashboard/src/saturation/`.

**Consumes:** `skulkr quota --json`.

**Produces:** `QUOTA_PATH = 'api/quota'`. GET runs `quota --json`; POST `?resume=<label>` runs `quota resume <label>` and answers the new listing.
`useQuota()` polls it every 30 seconds while the page is visible, and is null in a snapshot.

- `Shell` draws `<QuotaBar />` between `nav` and `actions`, centered in the space left. Each account is `PW [31% | 4%]`: percentages
  rounded down, a missing window left out with its separator, and an account with neither not shown.
- The weekly figure is bold: green under 50, yellow from 50, orange from 75, red from 90. The 5-hour one is dim, yellow from 70, red from 90.
  Use weasel tokens, readable in light and dark.
- A held account gets a pause mark with a label for screen readers. Clicking an item opens a popover with the full rows, the reset times,
  and a **Resume** button for weekly and overage holds.
- Under the width where it no longer fits, the bar shrinks and clips. The title and the controls keep their place.
- A live run's card whose account badge matches a held account (no badge on a Claude run matches `CLAUDE`) says
  `held: PW 5-hour limit, resumes 11:30pm`.

- [ ] **Step 1: Write the failing tests:** both windows; one window with no separator; no windows, no item; each color level by
  class; the pause mark; Resume POSTing `resume=PW` and showing the answer; a failed fetch leaving the header as it was; the
  route refusing a POST that names no account; the held line on a card.
- [ ] **Step 2: Run each file from `dashboard/`.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run each file.** Expected: PASS.
- [ ] **Step 5: Look at it** in a browser, light and dark, at 1440 and 700 pixels wide, on the Scour and Audits pages, with a stand-in
  listing holding one held account and one with only a weekly figure.
- [ ] **Step 6: Commit** `dashboard: each account's limits in the top bar`.

### Task 7: Check it for real, and land it

- [ ] **Step 1: Run `npm run test:all` and the typecheck on the fleet.** Expected: PASS.
- [ ] **Step 2: From the worktree, with `SKULKR_QUOTA` set to a scratch directory, run one `match` job on Haiku.** Expected: `skulkr quota`
  shows both figures, within a point of `~/.claude-pw/rate-limits.json`. This costs about a cent.
- [ ] **Step 3: In the same scratch directory, run `skulkr quota limit PW --5h 1`, then start a delve.** Expected: it holds, starts no job, and
  `scour halt` ends it.
- [ ] **Step 4: Have the branch reviewed, and fix what holds.**
- [ ] **Step 5: Ask Mike before merging to `main`.** The merge reaches every live drain at its next start.
- [ ] **Step 6: Once merged, stop onto's `watch-delves.sh`** if it is still running, after `skulkr quota` shows PW, and update the
  memory note `no-metered-usage`.

Overage itself cannot be produced on purpose without paying for it. Task 2's stand-in is the proof until a real one happens.
