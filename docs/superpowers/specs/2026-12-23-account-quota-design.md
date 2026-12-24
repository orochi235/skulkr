# Account quota: hold model jobs before they turn metered

Status: written for Mike's approval, 2026-12-23. Items marked *(call)* are the author's choices, not Mike's.

## Why

A Claude account on plan usage can run past its 5-hour or weekly limit into overage, which is billed. Mike, 2026-12-23:
"i mainly want to prevent metered usage", and "can we wire it into the skulkr server? so that it keeps track for any
agents it's connected to?"

Today skulkr notices only afterward: `meteredOf` (`src/agent/claude.mjs`) infers overage from a finished job's cache
writes, and the delve ends after that pass. The delve queue's drain does not stop, so it starts the next area.

## Goals

- No skulkr job starts on an account near a limit, and none keeps running on one in overage.
- One reading per account, shared by every project on this machine.
- The state is visible in the terminal and on the dashboard, with what is held and until when.

Not goals: Codex's limits (shown as `unknown`), switching accounts to dodge a limit, and stopping interactive Claude Code
sessions. Those sessions still count toward the readings.

It would be a failure if protection depended on the dashboard, the service, or an interactive session being open.

## What it does

| Situation on an account | What skulkr does |
|---|---|
| 5-hour at 80% or more | Holds its work, and resumes by itself once that window resets |
| Weekly at 80% or more | Holds until a person clears it, even if the week resets first |
| In overage | Stops its running jobs, and holds until a person clears it |
| No recent reading | Starts one job; the rest wait for the reading that job brings |

- A hold applies to one account. Projects and jobs on another account carry on.
- A held run waits in place, as under `scour pause`: a delve before its next pass, a fix run before its next batch, a
  drain before its next start. It keeps its lease, and `scour halt` still ends it.
- Clearing a weekly hold allows work until that weekly window resets. Clearing an overage hold allows one job, whose
  reading decides the rest. Overage always holds again.
- When several holds apply, work waits for all of them.
- Stopping a job in overage discards its pass, about $2 of work. Mike chose this over letting jobs finish, 2026-12-23.
- `--metered`, which already approves metered spending for a run, overrides all of this for that run.

## Approaches

1. **A check in the shared job code (picked).** Every delve, fix run and drain asks before it starts work, reading one
   file per account. It holds with nothing else running.
2. **A check in the server.** One place to look, but `skulkr service` was not running when this was designed, and
   delves run as their own processes, so nothing would be protected while it is down.
3. **A separate watcher that calls `scour pause`,** as the stopgap for onto's first delves does. It can die unnoticed, it
   pauses a whole project rather than an account, and each batch needs its own.

## Where readings come from

1. **Claude's stream.** `claude -p --output-format stream-json --verbose` emits a `rate_limit_event`. Observed on the PW
   account, Claude Code 2.1.357, 2026-12-23:

       {"status":"allowed","rateLimitType":"five_hour","overageStatus":"allowed","isUsingOverage":false,
        "unifiedWindows":{"five_hour":{"utilization":0.04,"resetsAt":1798090200,"status":"allowed"},
                          "seven_day":{"utilization":0.01,"resetsAt":1798455600,"status":"allowed"}}}

   `utilization` is a fraction. `src/progress.mjs` already reads this stream and ignores the event. Jobs run without a
   progress filter use `--output-format json` and emit no events, so they have to stream too.
2. **The status line's file,** `<config dir>/rate-limits.json`: `{"at":<epoch>,"rate_limits":{"five_hour":
   {"used_percentage","resets_at"},"seven_day":{…}}}`. Percentages, refreshed only while an interactive session is open,
   and silent on overage. The newer of the two readings counts for each window.

Anthropic documents `rate_limit_event`, but not `unifiedWindows` or `isUsingOverage`, and documents no web API for a Team
plan's quota. So:

- A missing field reads as unknown, never as zero, and never crashes a job.
- `meteredOf` stays as the fallback, and what it finds now places an overage hold on the account.
- A window whose reset has passed is no longer a reading.
- A job that brings no reading at all does not hold the rest forever: they go on under `meteredOf` alone, and `skulkr
  quota` shows `unknown` *(call)*.

## Surfaces

    $ skulkr quota
    PW    5h 82%  held, resumes 11:30pm   week 14%
    MSB   5h –                            week 39%
    GPT   unknown

- `skulkr quota [--json]` lists the accounts.
- `skulkr quota resume <account>` clears its weekly or overage hold.
- `skulkr quota limit <account> [--5h N] [--week N]` sets its thresholds. The default is 80 for both.
- The dashboard's top bar shows the basic percentages in its center, small, on every page (Mike, 2026-12-23). It goes in
  `Shell.tsx`, the header every page shares, between the page switch and the controls at the right:

       weasel ▾   Scour | Audits        PW [31% | 4%]   MSB [39%]        ⚙  ◐

  Each account is one item in the status line's format, `[5-hour | weekly]`: a missing window is left out with its
  separator, and the weekly one is bold and colored by level (green, yellow from 50, orange from 75, red from 90). An
  account shows once it has a reading, and a held one carries a pause mark *(call)*. Clicking an item opens the full rows
  below *(call)*. On a narrow window the items give way before the title or the controls do *(call)*.
- That panel shows the same rows as `skulkr quota`, with a button that clears a hold. Each held run on the page says which
  account and limit it waits on.
- A run's log says when it is held, why, and when it resumes.

Accounts are named by `accountLabelFor` (`src/account.mjs`).

## Constraints

- Readings, holds and thresholds are machine-wide, outside every repository and beside no project's state *(call:
  `~/.local/state/skulkr/quota/`, thresholds in `~/.config/skulkr/`)*. Several processes write them at once, so each write is
  whole or absent.
- A reading is recent for 15 minutes *(call)*, matching the stopgap.
- A fleet job spends the account signed in on its node, so its reading belongs to that node's account, not to the
  machine that sent it. The reading travels home in the job's output, as progress lines do.
- Session mode (`scour next`) hands out no task on a held account; it prints `pause <area>: <why>`, as it does for a pause.
- Jobs already under way when a threshold is crossed finish. The room above 80% is what covers them.

## Left to the builder

File formats, module boundaries, how a running job is stopped when its stream reports overage, how the waiting jobs hand
off when there is no recent reading, and the dashboard's layout within its existing style.

## How we will know it works

Tests feed recorded events and files through the real check, covering:

- each row of the table above, and two accounts where only one is held;
- a 5-hour hold that ends at its reset, and a weekly one that does not;
- a hold cleared by hand, then placed again by overage;
- missing fields, a missing file, and two processes writing at once;
- a job stopped when its stream turns to overage, with its pass not counted;
- `--metered` overriding a hold.

No test spends quota. Overage itself has not been observed, so the first real one should be checked against the log.

## Related

- `docs/HANDOFF.md`, "Claude account switching in the Agents prefs tab", and `docs/TODO.md`, "A drain runs on the
  dashboard's Claude account, always". This works with either outcome: it asks which account a job will use when it starts.
- Once this lands, onto's `watch-delves.sh` stopgap is no longer needed.
