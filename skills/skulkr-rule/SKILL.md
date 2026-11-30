---
name: skulkr-rule
description: Record a ruling on a skulkr scour defect — a fix run's `question` verdict or a design-sized defect set aside to ask — so the Scour page and the fix plan see it. Use whenever a session resolves, decides, files, or dismisses a scour question or design-sized defect, including when Mike talks one through and makes the call himself.
---

# Rule on scour questions

A ruling exists only once `skulkr scour rule` records it. A TODO entry, a commit message or a chat answer alone leaves
the defect showing `question` or design-sized on the Scour page, and leaves its count in the fix queue.

Run from the project's repository root, with `--tenant <name>` when the project is registered (weasel is). `skulkr`
means `node ~/src/skulkr/bin/skulkr.mjs`.

1. **See what waits:** `skulkr scour rule <area>` lists each defect awaiting a ruling with its claim, where, and the
   fixer's reason. Read the code it cites before deciding.
2. **Decide**, one of:
   - `fix`: it is a defect and a fixer can fix it as described. Put the direction in `--why`; the next fixer reads it.
   - `dismiss`: not a defect. `--why` says why.
   - `filed`: real, but too big or needs a design. File it where the project files work first (weasel: an entry in
     `docs/TODO.md`), then pass `--in` naming that place and the entry's first words.
   - `fixed`: already fixed outside a fix run, by hand or by another change. `--in` names the commit that fixed it.
   - `fixed`: already fixed outside a fix run, by hand or by another change. `--in` names the commit that fixed it.
   A call that is Mike's to make (a product or API decision) goes to him as a question before any ruling.
3. **Record it:** `skulkr scour rule <area> <ids…> <fix|dismiss|filed|fixed> --why "<reason>" [--in "<where>"]`. Defects
   sharing one ruling and reason go in one call. It appends to `.skulkr/scour/rulings.jsonl` and commits that file
   alone on the checkout's branch. Commit any TODO entry from step 2 yourself, by explicit path.
4. **Check:** `skulkr scour rule <area>` no longer lists them.

A `fix` ruling only puts the defect back in the plan; queueing a fix run (`skulkr scour queue add <area>`) is a
separate step, taken only when asked. Leave pushing to whoever owns the project's `main`.
