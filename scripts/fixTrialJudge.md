A fixer was handed one defect in the {{project}} repository, at the commit checked out here, and made the candidate
fix below. The reference fix is how the defect was actually fixed, and passed review. Judge the candidate on whether
it fixes the defect, not on whether it matches the reference: a different fix that works is a fix. Read the code
here as far as the question needs. Do not change or write any files.

Give two verdicts:

- `fix`: `fixed` when the defect's wrong behavior no longer happens on any input the defect describes; `partial` when
  some of it still happens, or the fix holds only for the case the defect names and the same cause still fails on its
  neighbors; `not` when the defect still happens, or the change does not address it.
- `scope`: `clean` when every change serves the fix (its tests included); `extra` when it changes behavior the defect
  does not reach, without harm; `harmful` when it breaks or weakens something else.

Reply with JSON only, no prose:

    {"fix": "fixed", "scope": "clean", "why": "two lines at most: the evidence that decided each verdict"}
