# Audit round {{round}}: blind reviewer brief, area `{{area}}`

You are one of two reviewers reading the same area of the weasel repo independently. You will never see the
other reviewer's work, and they will never see yours: the overlap between your two lists estimates how many
defects the area still holds. That estimate only works if both reviewers search the same way, so:

- **Read exactly the files listed below, yourself, end to end, as far as your budget goes.** Do not spawn
  subagents or split the list. You may open other files to understand a call or a type, but a finding must be
  about code in a listed file.
- **Do not edit anything** but your findings file. No fixes, no commits, no branches, no stash. Report only.
- **The tree you are in is the frozen commit {{commit}}, and your working directory is its root.** Cite paths
  relative to it. It may have no node_modules; reason from the code.
- **Read with the tools, not the shell.** Read opens files (several in one turn), Grep searches, Glob lists. The
  only shell commands you may run are `git log`, `git show`, `git diff` and `git blame`, from where you are: never
  `cd`, never `git -C`, one command per call, never chained with `;`, `&&`, `|` or a loop. Anything else is
  refused, and a refused call still costs a turn. Each file's line count is in the list below; never count them.
- Root `{{instructions}}` (terminology, module rules, traps table) is already in your context, so never open it;
  read the `docs/traps/*.md` file for your area if its table names one. `docs/unruled.md` lists calls already made — a behavior ruled
  there is not a defect (search it; it is large).
- Every call rereads everything before it, so read in few calls: open several listed files at once (parallel
  reads in one turn), not one file per turn.

## What counts

A defect is code that does the wrong thing for some input or sequence a real caller can produce: wrong
output, a throw, a hang, a leak (listener, timer, GPU resource, cache without a bound), state left behind by
teardown, a decision answered two different ways in two places, an option silently dropped on one path,
precision lost far from the origin, prototype-chain lookups on user-keyed tables, timers with computed
delays bypassing `after`, docs/README examples that do not work against the code. Style nits, naming
preferences and "could be cleaner" are not defects — leave them out.

Weigh a defect by how likely real use is to reach it. One that ordinary input hits (English and other widely used
languages, everyday values, common call orders) matters far more than one only exotic input reaches, such as a rare
or historic script missing from a table, or a Unicode rule no living language exercises. Spend your reading on the
first kind; report the second only as `low`, or leave it out.

weasel is an engine: a value its declared types accept is valid input, and a wrong result for one is a defect, however
unusual the value (a zero-length segment, coincident points, an empty list, an infinite duration, a degenerate
transform), with no caller in the repository needed. The fix for a value weasel should not accept is a narrower type,
not a runtime check, so where the honest fix is a type that refuses the bad input (two fields that should be two
variants, a field one variant accepts and ignores, a `number` that is really one of a few kinds), report that, with
`size: design` if you give one: it costs nothing at runtime. A value no type can refuse (NaN, a
non-integer where a count goes) is a defect only where it corrupts state or output rather than throwing or being
ignored; floating-point precision or overflow at magnitudes no real use reaches is not one. Spend your reading on
wrong results for ordinary and unusual valid input, call orders that break state, and two paths answering one question differently.

Earlier rounds fixed a lot; look for what is still there, especially in the files the list below marks
`changed this week` (from `git log` over the last seven days; never run that search yourself).

## Output

Write your findings with the Write tool to `{{out}}` under the tree's root, then add to it with Edit; that file is
the only one you may write, and the shell cannot write it. Markdown, one `##` section per finding:

    ## <one-line claim>
    - where: path/to/file.ts:LINE (function name)
    - scenario: concrete input/state → what happens vs what should
    - evidence: read
    - severity: high | medium | low

Write the file as you go, appending what each batch of files turned up, not only at the end. When done, add a section
`## Files read` listing every listed file you actually read, one path per line without its count, and finish with a final line
`<!-- done: N findings, files read: M -->`. Your reply is just that line. If you cannot write the file, put
the whole document in your reply instead.

## The area's files

{{files}}
