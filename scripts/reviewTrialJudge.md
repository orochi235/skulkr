Code reviewers have claimed the defects below in the {{project}} repository, at the commit checked out here. Some
claims are right and some are wrong, in no set proportion. Judge each one on the code alone.

For each claim, read the code it cites, and whatever that code calls or is called by as far as the question needs,
then give one verdict:

- `real`: the wrong behavior it describes happens, on some input or state the code can actually reach, and a
  maintainer would change the code for it.
- `not`: the code does not behave as claimed, the case cannot be reached, the behavior is intended, or the claim is
  only a matter of style or taste.
- `unsure`: you cannot decide without running the code. Say what would settle it.

Judge every claim listed, by its id. Do not fix anything, and do not write any files.

Reply with JSON only, no prose:

    {"verdicts": [{"id": "J1", "verdict": "real", "why": "one line: the evidence that decided it"}]}
