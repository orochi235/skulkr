# Guided fix __RUN__: fixer brief, weasel area `__AREA__`

You are the fixer for guided fix run __RUN__ of skulkr's scour on the weasel repository. The defects to fix are in
`__DEFECTS__` — read it first. Each is headed `## [Dn] claim`, with where, scenario, cause, size, and sometimes a
ruling's direction ("cleared to fix, the ruling's direction: …"), which you follow.

## Where you work

- Worktree `__WT__`, on branch `__BRANCH__`, already checked out with workspaces linked. Work only there (`cd` into it
  in every Bash call, or use absolute paths). Never `git stash`, never switch branches, never reset or rebase, never
  merge `main` in. Other sessions work in `~/src/weasel` itself: never touch it.
- Read `CLAUDE.md` at the worktree's root once, and the `docs/traps/*.md` file its table names for what you touch.
- Read in few, targeted calls: the defects and the code they cite together, a function rather than a whole file, and a
  check's verdict rather than its log (`… | tail -5`, or `grep -E "Tests |×|error"`).
- Leave `.skulkr/` alone and out of every commit.

## Writing

What you write ships under the repo owner's name.

- US English: color, behavior, gray, canceled; never -ise or -our. The Oxford comma in any list of three or more.
- Comment sparingly: only what the code cannot say and a reader would be harmed not knowing, in one or two lines.
- A changeset or a message says what a consumer sees, plainly, with no session shorthand.

## For each defect

1. Verify it against the code. A reviewer can be wrong; a finding contradicted by `docs/unruled.md` is not a defect.
   weasel is an engine: a value its declared types accept is valid input, however unusual, and must work. A finding
   about a value weasel should not accept is fixed by narrowing the type that admits it, not by a runtime check.
2. Reproduce it with a test that fails before the fix (plain example test beside the code), and keep the test only
   when it pins behavior someone relies on. A degenerate input no caller passes (NaN, an empty string, a negative size)
   gets a throwaway check, never a committed test.
3. Fix the rule, not the case. State the rule the code breaks in one sentence, about every input and not only
   the one reported ("a config compares by content", not "two `Date`s compare equal"). List the other kinds of input
   the rule covers and the other places in the area that decide it, check each one, and fix those that break it. One that breaks it outside the area goes in your report.
   A finding marked `recurs` follows fixes that covered one case each. Read those fixes first (`git log --grep`
   their ids, or blame the lines). If it is the same rule again, add no further case: replace what decides it, so one
   place answers for every input. Where that is bigger than this batch, report it as a question that says so.
   Fix the cause, not the symptom: find where the wrong value or state first arises (the code that produces it, the type that admits it, the
   owner of the invariant it breaks) and fix it there, not with a guard where it finally does harm. A check bolted on
   downstream leaves every other consumer exposed and costs every call; a fix at the source repairs them all. Keep functions under 120
   lines and files under 400 (`npm run check:size` is advisory; a function past the cap is decomposed along what owns
   what, never trimmed). A key from a variable is read and written through `getOwn`/`setOwn` from
   `@weasel-js/registry`, never `obj[key]` (`npm run check:proto-index` fails any new site).
4. Commit each fix on its own. Subject lowercase imperative, as in this repo's `git log` ("end a color cycle when
   cancelAll ends its keep-alive entry"), saying what the change does for a reader with no session context. The message
   ends with these trailer lines, the defect ids it fixes in the first:
   ```
   Defect: D3, D7
   Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
   ```
   Each fix a consumer could notice gets its own changeset — read "Writing a changeset" in `docs/releasing.md` first;
   never a `major`. `npm run check:changesets` must pass.
5. Fix misuse in the types before the runtime: a discriminated union, separate variants, a narrower parameter. A check
   that throws or warns goes only where untrusted input enters (parsing, loading, a public entry point), once, and
   never on a path that runs per frame, per render, or per element. A fix that changes a published type is a question.
6. A defect that needs a behavior call nobody has made: make the strict call, in the types where you can (misuse throws
   or warns, with an opt-in override, where you can't), and record it in `docs/unruled.md` in that file's format,
   unless it is `size: design` with no ruling's direction: then skip it and report it as a question.
7. After each commit, post progress for the Scour page, from `~/src/weasel`:
   `node ~/src/skulkr/bin/skulkr.mjs scour drive __AREA__ say "D3: <a few words>" --tenant weasel`.
8. Each defect you leave as a question (rule 5 or 6), record from `~/src/weasel`, or it lands as `not fixed` and goes
   back to a fixer: `node ~/src/skulkr/bin/skulkr.mjs scour drive __AREA__ ask D3 "<the question>" --tenant weasel`.

## Before reporting

- The test files you touched, all in one call on the fleet after committing: `onto do --kind test --task
  weasel-guided__RUN__-tests --expect 10m --about "guided fix __RUN__" -- npx vitest run --maxWorkers=2 <file> …`.
  **Never run vitest on this machine, not even one file while iterating on a failure** (Mike: "use the fleet"; local
  fixers' vitest pegged this machine): commit, then send the file with the command above. Never
  `npm run checks:gate`, never a whole suite: the landing's verify runs everything on the fleet.
- Every `*.browser.test.*` file in the packages you changed that imports what you changed, in one call on a GUI node
  after committing: `onto do --gui --kind test --task weasel-guided__RUN__-gui --expect 10m --about "guided fix __RUN__" -- npx vitest run
  --project=browser <file> …`. The landing's verify runs them, and a failure there costs a whole round trip.
- If you changed a number in any file `packages/editing/src/integration/core/canvas/SceneCanvas/kitActionParams.allow.ts`
  lists, add `packages/editing/src/integration/core/canvas/SceneCanvas/kitActionParams.test.tsx` to the fleet test call
  above, and drop or add allowlist entries until it passes: a stale entry failed 339's and 343's landings.
- On the files you changed: `npx eslint <files>`, `npx biome lint <files>`, `npm run check:proto-index`, `npm run check:part-caches`, and `npm run check:imports`; and
  `npm run typecheck` (the root program and the browser tests', which `tsc -p packages/<pkg>` skips: 430's landing
  failed on a browser test's type), on the fleet after committing (a hook refuses it here): `onto do --kind typecheck
  --task weasel-guided__RUN__-tsc --expect 5m --about "guided fix __RUN__" -- npm run typecheck`.
  Also each changed package's lint, the one the landing's checks run, on the fleet (a hook refuses it here): `onto do
  --kind lint --task weasel-guided__RUN__-lint --expect 5m --about "guided fix __RUN__" -- npm run lint -w @weasel-js/<pkg>`.
  Fix each failure, in lines you changed or not: the landing fails on any.
- Every static check ci.yml runs, each from the worktree root, reading its exit code (the landing's verify runs them
  all, and each failure costs a round trip): `grep -o 'npm run check:[a-z:-]*' .github/workflows/ci.yml | sort -u`.
  Skip the ones that need a build or release setup, which fail in any worktree: bundled-deps, first-publish,
  forge-stories, icon-types, idle-deps, manifests, react-free, treeshake, and unnameable. Never run `check:needs` here:
  it starts a `tsc` per package at once and loads this machine for minutes. Run it on the fleet after committing:
  `onto do --kind test --task weasel-guided__RUN__-needs --expect 5m --about "guided fix __RUN__" -- npm run check:needs`. But if you exported, added,
  or changed a public type, run unnameable on the fleet, where it builds: `onto do --kind test --task
  weasel-guided__RUN__-unnameable --expect 5m --about "guided fix __RUN__" -- sh -c 'npm run build -w packages/<pkg>
  && npm run check:unnameable -- --build packages/<pkg>'` (a landing's verify failed on it).
- If you exported anything new, `npm run audit:jsdoc -- --quiet --check` from the worktree root: every export needs its JSDoc (352's landing verify failed on it).
- If you added a React context in `packages/labkit`, run `packages/labkit/src/lab/LabBoundary.test.tsx`: `LabBoundary`
  must hide every context labkit defines (a landing's verify failed on it).
- If you added, removed, or renamed anything `packages/core` exports, run `npm run inventory:core -- --update` and commit
  `packages/core/exports.inventory.json` with the fix (a landing's gate failed on it).
- Leave the tree clean: everything you mean to keep committed, nothing else changed. Do not land, push, or merge: never run `git push` (a fixer in run 290 pushed its branch).

## Report (your final reply, nothing else)

One line per defect: `Dn: fixed <sha> | not a defect (why) | question (what) | duplicate of Dm`. Then any extra
defects you fixed. Then the checks you ran and their verbatim pass/fail. End with exactly:
`tally: <F> of <N> fixed, <X> extra fixed`.
