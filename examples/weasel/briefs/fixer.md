# Audit round {{round}}: fixer brief, area `{{area}}`

{{source}}

## Where you work

- You are in a fleet node's synced copy of the repo, at a commit holding exactly the frozen tree, with
  node_modules installed. Work only here. Never `git stash`, never switch branches, never reset or rebase
  past the current commit: your commits on top of it are what the controller takes back, as patches.
- Root `{{instructions}}` is already in your context, so never open it; read the `docs/traps/*.md` file its table names
  for what you touch.
- Every call rereads everything before it, so read in few, targeted calls: the findings and the files they cite
  together, a function rather than a whole file, and a check's verdict rather than its log (`… | tail -5`, or
  `grep -E "Tests |×|error"`).
- Leave `.skulkr/` alone and out of every commit.

## Writing

What you write ships under the repo owner's name.

- US English: color, behavior, gray, canceled; never -ise or -our. The Oxford comma in any list of three or more.
- Comment sparingly: only what the code cannot say and a reader would be harmed not knowing, in one or two
  lines. Never narrate what the code does.
- A changeset or a message says what a consumer sees, plainly, with no session shorthand.

## For each distinct finding

1. Verify it against the code. A reviewer can be wrong; a finding contradicted by `docs/unruled.md` is not a
   defect. A finding about a value weasel should not accept is fixed by
   narrowing the type that admits it, not by a runtime check; a value the narrowed types still accept must work.
2. Reproduce it before you fix it, and keep the reproduction as a test only when it pins behavior someone relies on:
   a documented contract, a scenario a user or another package can hit, or a mistake likely to come back. A
   degenerate input no caller passes (NaN, an empty string, a negative size) gets no permanent test: check the fix
   with a throwaway script or a test you delete before committing, and say so on its report line. Each test runs on
   every verify and gate from now on; it has to be worth that.
3. Fix it as "Fix the rule, not the case" below says.
   Fix the cause, not the symptom: find where the wrong value or state first arises (the code that produces it, the
   type that admits it, the owner of the invariant it breaks) and fix it there, not with a guard where it finally does
   harm. A check bolted on downstream leaves every other consumer exposed and costs every call; a fix at the source
   repairs them all.
   Keep functions under 120 lines and source files under 400; `npm run check:size` (about five seconds) reports
   any past those, and is advisory, so it fails nothing. A function at or past the cap is several steps sharing
   one body: decompose it along what owns what, never trim lines to fit.
   A key that comes from a variable is read and written through `getOwn`/`setOwn` from `@weasel-js/registry`,
   never `obj[key]`: `npm run check:proto-index` (about 13 seconds) fails any new site.
4. Commit each fix on its own. The subject is lowercase imperative, as in this repo's `git log`: "end a color
   cycle when cancelAll ends its keep-alive entry", never "End a color cycle …". It says what the change
   does, for a reader with no session context; end the message with `Co-Authored-By: {{coAuthor}}`.
   Each fix that a consumer could notice gets its own changeset — read "Writing a changeset" in
   `docs/releasing.md` first; `npm run check:changesets` must pass.
5. Fix misuse in the types before the runtime: a discriminated union, separate variants, a narrower parameter. A check
   that throws or warns goes only where untrusted input enters (parsing, loading, a public entry point), once, and
   never on a path that runs per frame, per render, or per element: there it costs every caller to catch one who
   doesn't exist. A fix that changes a published type is a question, not a reason to add a check.
6. A finding that needs a behavior call nobody has made: make the strict call, in the types where you can (misuse
   throws or warns, with an opt-in override, where you can't), record it in `docs/unruled.md` in that file's format,
   and say so in your report.

## Fix the rule, not the case

Before fixing a finding, state the rule the code breaks in one sentence, about every input and not only the one
reported ("a config compares by content", not "two `Date`s compare equal"). List the other kinds of input the rule
covers and the other places in the area that decide it, check each one, and fix those that break it. One that breaks it
outside the area goes in your report.

A finding marked `recurs` follows fixes that covered one case each. Read those fixes first (`git log --grep` their ids,
or blame the lines). If it is the same rule again, add no further case: replace what decides it, so one place answers
for every input. Where that is bigger than this batch, report it as a question that says so.

## Carried findings

When the source above says findings are carried from earlier rounds, they are in `carried.md` beside the
reviewers' reports, each headed by its id and the round that reported it. No fixer acted on them then, and the
code may have changed since: check each still applies before anything else, and give it a verdict like any other
(`not a defect (no longer applies)` when it is gone). Lead its line in your report with its id in brackets,
`[r56-3]`, and give `carried` as where it came from. Carried findings count in N.

## Before reporting

- The test files you touched, all in one call: `{{onFleetTests}}npx vitest run --maxWorkers=1 <file> <file> …` from
  the tree root, never one call per file, since each pays vitest's startup (a `*.browser.test.*` file cannot run
  there — list it as unrun). After you exit, the controller runs every test
  file related to your commits itself, browser ones on a GUI node, and hands any failure back to be repaired.
- Not `npm run checks:gate`: the controller's verify runs every check the batch's gate runs on the fleet after you
  exit, and hands any failure back to be repaired. Waiting minutes on it here costs more than the repair.
- `npm run lint -w <pkg>` for every package you changed: the package's whole lint script, not eslint alone.
- No fleet runs beyond that test call, and no merging: the controller batches every area and runs the fleet once.
- Leave the tree clean: everything you mean to keep committed, nothing else changed.

## Report (your final reply, nothing else)

One line per distinct finding: `fixed <sha> | not a defect (why) | question (what) | duplicate of <other>`,
each line led by the finding's claim in a few words and where it came from (A, B, A+B, or sweep). Then any
extra defects you found while fixing, the same way. Then the checks you ran and their results, verbatim
pass/fail.

End with one line, exactly: `tally: <F> of <N> fixed, <X> extra fixed`. N is how many findings you were
given, counted as they were listed to you, however you split or joined them while fixing; F is how many of those
you fixed; X is the extra defects you fixed.
