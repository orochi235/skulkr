# Running weasel's guided rounds

`docs/scour.md` ("Guided fix runs", "Guided groups") says what a guided run is. These are the steps a session takes to run
one on weasel. Each call runs from `~/src/weasel`, with `S=/Users/mike/src/skulkr/bin/skulkr.mjs`. The number a round moves is the
area's open defects on `node $S scour queue ls --tenant weasel`.

1. **Open.** `open.sh <area>` opens one area over its open defects (up to 32), `group.sh <areas…>` opens a group, and
   `hybrid.mjs --open` picks a group of related small areas (`--floor N` lowers the open defects it needs). Each writes
   a fixer brief from `brief.md` into `$TMPDIR/skulkr-guided/` and prints its path.
2. **Fix.** Give a background general-purpose subagent only "Read your brief at <path> and do exactly what it says."
   Two fixers at once. Fixers run no vitest here, even one file: test runs go to the fleet.
3. **Rule what it reports.** `scour rule <area> Dn dismiss --why …` for a defect that isn't one, `… fixed --why … --in <sha>`
   for one already fixed, and `scour drive <area> ask Dn "…"` for a question. File what it found and left in weasel's
   `docs/TODO.md`, committing only that file, since other sessions commit there.
4. **Land.** `nohup node $S scour drive <area> --land --tenant weasel > <log> 2>&1 &`, and open the next area at once.
   A group lands by its first area.

## When a landing goes wrong

- **A failed verify** prints `land: not started`. Find the failing test in
  `~/.local/state/weasel-skulkr/scour/fix-<N>/jobs/*/verify-guided-*/verify.log` and send it to the fixer. Its worktree is usually
  gone: have it add it again on the same branch and run `node scripts/link-workspaces.mjs`. Then `scour drive <area>`
  takes the run back up, and `--land` again.
- **Waiting on a log:** `until grep -qE '^land: (main |not started|.*gave up)|joins .* landing|left out' <log>`. A branch that
  `joins … landing` lands in the other run's log, and one left out of its batch still ends `land: main fast-forwarded`.
- **A landing another session's lease refuses** starts with `CLAUDE_PID=<that session's pid>`.
