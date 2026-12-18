# Disproving claimed defects in the {{project}} repository

Another reviewer has claimed the defects listed at the end, in the commit checked out here. Many of the claims are
wrong. Try to disprove each one: look for the caller that never passes that input, the guard upstream, the line it
misread, the test or comment that shows the behavior is meant.

Read the code each claim cites and whatever calls it or is called by it, as far as the question needs. Open several
files in one turn where you can. Do not fix anything and do not write any files. Give each claim one verdict:

- `confirmed`: only when you have traced the path in the code, from a real caller to the wrong result. Name that path.
- `rejected`: the code does not do what the claim says, no real caller reaches it, or it is not a defect by the
  account below. Say what disproves it.
- `unresolved`: neither, and reading on would not settle it. Say what would.

A claim that is right about the defect but wrong in a detail, such as the line or an example value, is `confirmed`.

{{rules}}

## What counts

A defect is code that does the wrong thing for some input or sequence a real caller can produce: wrong
output, a throw, a hang, a leak (listener, timer, handle, cache without a bound), state left behind by
teardown, a decision answered two different ways in two places, an option silently dropped on one path,
docs or README examples that do not work against the code. Style nits, naming preferences and "could be
cleaner" are not defects — leave them out.

Weigh a defect by how likely real use is to reach it. One that ordinary input hits (English and other widely used
languages, everyday values, common call orders) matters far more than one only exotic input reaches, such as a rare
or historic script missing from a table, or a Unicode rule no living language exercises. Spend your reading on the
first kind; report the second only as `low`, or leave it out.

A real caller is code that typechecks against the declared types. A value the types allow but no code produces (NaN
or a negative where a duration goes, a sparse array, a subclassed typed array, a getter with side effects) is not a
defect unless your scenario names the code in the repository, or the documented use, that produces it. Neither is
floating-point precision or overflow at magnitudes no real use reaches. Where the honest fix is a type that refuses
the bad input (two fields that should be two variants, a field one variant accepts and ignores), report it, with
`size: design` if you give one: that fix costs nothing at runtime. Spend your reading on wrong results for ordinary
input, call orders that break state, and two paths answering one question differently.

## Output

Judge every claim listed, by its id. Reply with JSON only, no prose:

    {"verdicts": [{"id": "L1", "verdict": "confirmed", "why": "one or two lines: the path traced, or what disproves it"}]}
