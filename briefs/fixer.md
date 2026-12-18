# Audit round {{round}}: fixer brief, area `{{area}}`

{{source}}

## Where you work

- You are in a copy of the {{project}} repository, at a commit holding exactly the frozen tree, with its
  dependencies installed. Work only here. Never `git stash`, never switch branches, never reset or rebase past
  the current commit: your commits on top of it are what the controller takes back, as patches.
- Follow the repository's own instructions. Its root `{{instructions}}` is already in your context, so never open it;
  read `AGENTS.md` or `CONTRIBUTING.md` at the root if there is one.
- Leave `.skulkr/` alone and out of every commit.
- Every call rereads everything before it, so read in few, targeted calls: the findings and the files they cite
  together, a function rather than a whole file, and a check's verdict rather than its log (`… | tail -5`, or
  `grep -E "Tests |×|error"`).

{{rules}}

## For each distinct finding

1. Verify it against the code. A reviewer can be wrong. A finding about a value the declared types allow but no code
   in the repository or documented use produces is `not a defect (input the types exclude)`.
2. Reproduce it before you fix it, and keep the reproduction as a test, beside the code in the repository's own style,
   only when it pins behavior someone relies on: a documented contract, a scenario a user or another package can hit,
   or a mistake likely to come back. A degenerate input no caller passes (NaN, an empty string, a negative size) gets
   no permanent test: check the fix with a throwaway script or a test you delete before committing, and say so on its
   report line. Each test runs on every verify and gate from now on; it has to be worth that.
3. Fix it as "Fix the rule, not the case" below says.
   Fix the cause, not the symptom: find where the wrong value or state first arises (the code that produces it, the
   type that admits it, the owner of the invariant it breaks) and fix it there, not with a guard where it finally does
   harm. A check bolted on downstream leaves every other consumer exposed and costs every call; a fix at the source
   repairs them all.
4. Commit each fix on its own, with a subject in the style of this repository's `git log` that says what the
   change does, for a reader with no session context.
5. Fix misuse in the types before the runtime: a discriminated union, separate variants, a narrower parameter. A check
   that throws or warns goes only where untrusted input enters (loading or parsing a spec), once, and never on a path
   that runs every frame or every sample: there it costs every caller to catch one who doesn't exist. A fix that
   changes a published type is a question, not a reason to add a check.
6. A finding that needs a behavior call nobody has made: make the strict call in the types where you can, and say so
   in your report as a question.
7. Leave the code no slower. On a path that runs per frame, per sample, per element, or inside a loop, a fix adds no
   allocation, copy, sort, scan, or lookup that was not there, and turns no constant-time step into one that grows
   with its input. Where the correct fix would cost more there, do the work once, where the value arises, and reuse
   it; if no fix keeps the cost, make it and say on its report line what it costs, as a question.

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

- The test files you touched, all in one call: `{{onFleetTests}}{{test}}`, naming every file. Never one call per file:
  each pays the runner's startup.
- `{{typecheck}}` and `{{lint}}`. Fix each failure and rerun it until all pass.
- No merging: the controller batches every area and tests the batch once.
- Leave the tree clean: everything you mean to keep committed, nothing else changed.

## Report (your final reply, nothing else)

One line per distinct finding: `fixed <sha> | not a defect (why) | question (what) | duplicate of <other>`,
each line led by the finding's claim in a few words and where it came from (A, B, A+B, or sweep). Then any
extra defects you found while fixing, the same way. Then the checks you ran and their results, verbatim
pass/fail.

End with one line, exactly: `tally: <F> of <N> fixed, <X> extra fixed`. N is how many findings you were
given, counted as they were listed to you, however you split or joined them while fixing; F is how many of those
you fixed; X is the extra defects you fixed.
