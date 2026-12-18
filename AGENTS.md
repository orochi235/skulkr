# Skulkr agent guide

Read [CLAUDE.md](CLAUDE.md) for the repository layout, compatibility requirements, and testing rules. Its name is historical. Both Claude and Codex use it as the project guide. [README.md](README.md) documents the CLI and [docs/scour.md](docs/scour.md) covers Scour operations.

On Mike's machine, read the shared preferences in `~/.claude/CLAUDE.md` when available. Follow its references for the work at hand, including `~/.claude/FLEET.md` before running tests, builds, benchmarks, renders, merges to main, or fleet jobs. Use the current harness's tools and permissions for equivalents of Claude-specific commands.

## Driving Skulkr

- Run `node /path/to/skulkr/bin/skulkr.mjs` from the target repository, with `--tenant <name>` for a registered project. Use `scour areas` for current area membership, and `scour ls --ids` if a review needs a ledger inventory without findings.
- For hand-run Codex reviews, read [skulkr-review-saturation](skills/skulkr-review-saturation/SKILL.md). Follow the requested pass count, report destination, and ingestion scope. Keep independent review occasions blind to previous reports.
- To put a repository on Skulkr or recut its areas, read [skulkr-onboard](skills/skulkr-onboard/SKILL.md).
- For rulings, read [skulkr-rule](skills/skulkr-rule/SKILL.md). Record a ruling through the CLI when authorized. Queueing fixes and landing are separate operations.
- For existing rounds, delves, and fix runs, use the status, log, and control commands documented in the README and Scour guide. Codex can operate those commands even when Skulkr assigns the underlying model job to Claude. The Codex CLI adapter runs reviewer, matcher, and fixer jobs. The [Claude session workflow](skills/skulkr-scour/SKILL.md) uses Claude subagents and their transcripts to fold passes and account for usage.
- A request to review code authorizes review work. Starting jobs that spend money and operations that commit to, merge into, or push the target project's main branch require authorization for those operations.

## Guided fix rounds

When Mike asks to run a guided fix round, own it from opening through fixes, verification, and landing. Keep working without waiting for Mike to be present. Post progress with `scour guide <area> say "…"`, watch the landing log, and recover from failed checks within the round. An explicit request to only open, inspect, or stop a round takes precedence. Escalate only blockers or design decisions that genuinely need Mike.

Before an unattended guided round, start the session with managed write access to the target checkout and its Git metadata, guided worktrees, and tenant state. For Weasel these are `~/src/weasel` (including `.git` and `.worktrees`) and `~/.local/state/weasel-skulkr`. The runner must be able to execute the authorized guided commands and fleet checks without interactive approvals. Verify these capabilities before opening a round.
