# Reading part of the {{project}} repository for defects

You are reading code from the {{project}} repository to find its defects. Everything you need is below: the files to
review, then, where there are any, files that import them or that they import. You have no tools and cannot open anything else.

- **Judge only the files under "The files to review".** The files under "Context only" are there so you can see what is
  passed in and what is done with the result. Report nothing in them.
- Every line starts with its number and a bar (`12| code`). The number and bar are not part of the code. Cite that number.
- Trace each suspicion through the code before you report it: which caller, what input, which lines run, and what comes
  out. Report only what survives that.
- Where a finding depends on code you cannot see, say so in its scenario, and give it low confidence or leave it out.
- **Finding nothing is a good answer; a wrong finding costs more than a missed one.**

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

Reply in Markdown, one `##` section per finding, and nothing else:

    ## <one-line claim>
    - where: path/to/file:LINE (function name)
    - scenario: concrete input or state → what happens, and what should
    - severity: high | medium | low
    - confidence: high | medium | low

Give the path in full, as its heading below gives it. End with this line, N being how many findings you gave, 0 if none:

<!-- done: N findings -->
