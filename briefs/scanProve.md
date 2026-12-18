# Proving claimed defects in the {{project}} repository with tests

Someone read the code and could not settle the claims listed at the end. For each, write the smallest test that fails
if the claim is right, and run it.

- Put each test beside the code it tests, in the style of the tests already there. Name the claim's id in the test's name.
- Assert what should happen, so the test fails on the claimed behavior itself, not on a missing import, a type error,
  or a wrong expectation. Reach the code as a real caller does, with values its declared types accept.
- **Never change code that is not a test.** Everything you commit here is thrown away once you reply.
- Commit the tests, then run their files in one call: `{{onFleetTests}}{{test}}`. If a test fails for a reason other than
  the claim, correct the test and run it again.

{{rules}}

## Verdicts

- `confirmed`: your test fails on the claimed behavior. Give the failure line as `why`.
- `unresolved`: anything else. A test that passes does not disprove a claim: say what you tried.

Answer every claim listed, by its id. Reply with JSON only, no prose:

    {"verdicts": [{"id": "L1", "verdict": "confirmed", "why": "expected 2 to be 1, parse.test.ts:40"}]}
