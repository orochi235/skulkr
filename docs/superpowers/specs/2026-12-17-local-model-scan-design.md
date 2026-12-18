# A local-model scan: design

Status: approved by Mike (2026-12-17). Plan: `docs/superpowers/plans/2026-12-17-local-model-scan.md`.

## Intent

A model running on teitou reads an area for nothing and lists possible bugs. Claude then tries to disprove each one.
The question the first build answers is whether that finds real defects cheaper than a Codex pass does, or finds ones
Codex and Claude miss. On weasel a Codex pass cost $0.23 and found 3.2 new defects (2026-12-06), about 7¢ each, matching
included. The scan is free, so its price is what Claude spends on the leads that turn out false.

**Goals:** a scan that can be pointed at any scour area, and a benchmark saying what it hits, misses, and gets wrong.

**Not goals:** fixing anything, running Claude Code on LM Studio, a dashboard view, or feeding the delve and fix queues.

**Failure even if it works:** an unverified lead reaching a ledger, or a round, delve, or fix run behaving differently
for a project that never runs a scan.

## Approaches

1. **Another `--sources` reviewer.** The least code, but every lead folds straight into the ledger as a defect. False
   alarms would raise the estimate of defects left, and $0 passes would lower the going rate the stop rule uses.
2. **A stage of its own, `skulkr scour scan` (picked by Mike, 2026-12-17).** More code; ledgers stay clean.
3. **Leads handed to the existing reviewers.** Breaks the blindness the estimates depend on.

## Scope

Built now: steps 1 and 2 below. Then stop and read the numbers.

1. **Scan and score:** bundle, scan, merge, and score against a ledger.
2. **Verify:** Claude rules each lead `confirmed`, `rejected`, or `unresolved`.
3. *Later, only if the numbers hold up:* file the confirmed leads in the ledger as one occasion, source `lmstudio`,
   carrying what verifying them cost. All the passes are one occasion, since they are merged before they are judged.

## The command

    skulkr scour scan <area> [--at <sha>] [--passes N] [--score [--key D1,…]] [--verify [--prove]]

- With no flags it scans and merges, spending nothing. `--score`, `--verify`, and `--prove` each start Claude jobs.
- `--at` defaults to `main`'s tip, and the area's files come from scour's areas there. With `--score`, both come from
  the area's landed ledger. `--key` adds defects checked by hand to the score.
- Results go to `<state>/scan/<area>/<time>/`: each bundle, each raw reply, `leads.json`, `verdicts.json`, and
  `report.md`. Nothing is written under `<state>/scour/` or in the project.

## Settings

A new `lmstudio` block in `src/config.mjs`. "Local" already means the local runner, mode, and fixers.

| Key | Default | |
|---|---|---|
| `baseUrl` | `http://localhost:1234/v1` | `SKULKR_BASE_URL` overrides it |
| `model` | unset | `SKULKR_MODEL` overrides it; unset, the scan refuses and lists what `GET /v1/models` offers |
| `bundleTokens` | 32,000 | the most a bundle may hold, leaving the rest of a 64K context for thinking and the reply |
| `passes` | 3 | |
| `concurrency` | 1 | raised only if measured throughput improves |
| `timeoutMin` | 20 | per request |

`budget` gains `scanVerify` ($3) and `scanProve` ($5). Off means not running the command: no existing path reads the block.

## How each part works

**Bundle.** The area's files at the frozen commit, each line numbered, then direct imports and direct importers marked
as context only, so findings must cite an area file. `importsAt` (`src/partitionGroups.mjs`) already reads relative
imports; workspace package imports are named in the log, not followed. An area over the budget is cut into several
bundles along its imports. Context is dropped first, tests before source and largest first, each drop logged. Tokens are
estimated from characters, then corrected by the `usage` the server returns.

**Scan.** A small HTTP client (`src/lmstudio.mjs`), no SDK and no tools given to the model. It is called from the
process running the command, not through a runner: there is no tree or shell for a runner to place. It streams,
through `node:http` rather than `fetch`, whose own five-minute limits a long think can pass.

**Format.** The reviewer's existing Markdown (`where`, `scenario`, `severity`, `confidence`), read by `parseFindings`,
not the handoff's JSON. `scenario` holds both its `trigger` and `consequence`. This also avoids depending on JSON schema
working with thinking on. A new brief, `briefs/scan.md`, carries the reviewer brief's "What counts" and says that no
findings is a good answer. The project's reviewer `rules` are included.

**Checks.** A reply must end in the `done` line, and each finding must cite an area file and a line that exists. A reply
without the `done` line is asked for once more, then logged and skipped. A finding with a bad citation is dropped and
counted.

**Server failures.** Not running, model not loaded, timeout, and context overflow each get their own message. The first
two end the scan before it starts; the others fail one bundle's pass and the scan goes on. The report counts them.

**Merge.** Plain code: same file, lines within 10, and claims sharing enough words. It leans toward keeping two leads
apart, since a duplicate costs a little verification and a wrong merge hides a bug. Each lead keeps how many passes
found it.

**Score.** The existing ledger matcher compares the leads with the whole landed ledger, and the review trials' scoring
(`scripts/reviewTrialKey.mjs`, moved to `src/`) sorts the matches: hits, misses, dismissed defects, and unmatched leads.
That key ignored a ledger moving to newer commits, which made it wrong for 331 of weasel's 591 landed ledgers
(2026-12-17), so it is fixed first. The ledger on disk is never written.

**Verify.** One read-only Claude reviewer job per area takes all the leads at once and tries to disprove each, with
`briefs/scanVerify.md`. A lead is `confirmed` only with the code path traced, `rejected` with the reason, and otherwise
`unresolved`. It is not told which leads the ledger holds, or how many passes found each.

**Prove.** With `--prove`, the unresolved leads go to one job that may write tests, in a throwaway tree whose changes are
discarded. A test that fails on the claimed behavior confirms the lead. A test that passes does not reject it. Tests run
on the fleet, as fixers' do.

## The benchmark

Weasel's `quantity.units` at `24267f500e`: 7 files, 909 lines, about 37 KB, so it fits in one bundle.

**Correction to what Mike was told:** the ledger holds 46 defects, but not all are known to exist at that commit. Its
passes moved to newer code after the 6th and again after the 24th, and fixes changed every file in between.

| Group | Defects | Use |
|---|---|---|
| Certain: found by passes 1–6 | 9 (D3–D11) | the score |
| Brought in from the parent area, or found on later code | 35 (D1, D2, and the rest) | each checked by hand against this commit before the run; those present join the score. D1 and D2 were fixed after this commit, so they were very likely there |
| Dismissed as not defects | 2 (D19, D28) | a lead matching one is a false alarm |

The report gives hits, misses, false alarms (rejected leads), confirmed leads the ledger lacks, leads by how many passes
found them, wall time, tokens per second, and Claude's cost per confirmed lead beside Codex's 7¢. One area of 9 to 44
defects shows whether this is worth pursuing, not a precise rate.

Claude's spend on the run is capped at $14: the matcher $3 an attempt for at most two, verify $3, prove $5.

## Before the benchmark can run

- The model downloaded and loaded on teitou, context at 64K or more, thinking on, network serving on.
- No fleet jobs on teitou during the run. The model takes about 34 GB of its 64, and a weasel suite up to 24, so both at
  once could swap and would spoil the timing. How the two share teitou day to day is left until the numbers are in.

## Tests

With a mocked server: bundling and its drops, merging, citation checks, the retry, every server failure, and one failed
bundle not ending a scan. Also that config resolution without an `lmstudio` block is otherwise unchanged. Building and
testing need no model, so they can go ahead while it downloads.

## Left to the builder

The claim-similarity threshold (set from the first real replies), the briefs' wording, file names, and how progress prints.
