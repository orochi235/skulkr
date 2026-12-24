---
name: skulkr-rule
description: Record a ruling on a skulkr scour defect — a fix run's `question` verdict or a design-sized defect set aside to ask — so the Scour page and the fix plan see it, and read the fix queue for defects that describe a symptom rather than its cause. Use on "ingest new questions", and whenever a session resolves, decides, files, or dismisses a scour question or design-sized defect, including when Mike talks one through and makes the call himself.
---

# Rule on scour questions

The triage stage does this skill's work unattended, one model job per area, and by default every area with a defect
awaiting a ruling goes through it as a fix run or delve ends (`skulkr scour triage ls`, `skulkr scour triage run
<area>…`; docs/scour.md "Triage"). This skill is the by-hand path: a session's or Mike's own call, and what triage put
on its ask list; a ruling recorded here takes the id off that list.

A ruling exists only once `skulkr scour rule` records it. A TODO entry, a commit message or a chat answer alone leaves
the defect showing `question` or design-sized on the Scour page, and leaves its count in the fix queue.

Run from the project's repository root, with `--tenant <name>` when the project is registered (weasel is). `skulkr`
means `node ~/src/skulkr/bin/skulkr.mjs`.

1. **See what waits:** `skulkr scour rule` lists every area with something awaiting a ruling; `skulkr scour rule <area>`
   lists each defect awaiting a ruling with its claim, where, and the
   fixer's reason. Read the code it cites before deciding.
2. **Decide**, one of:
   - `fix`: it is a defect and a fixer can fix it as described. Put the direction in `--why`; the next fixer reads it.
   - `dismiss`: not a defect. `--why` says why.
   - `filed`: real, but too big or needs a design. File it where the project files work first (weasel: an entry in
     `docs/TODO.md`), then pass `--in` naming that place and the entry's first words.
   - `fixed`: already fixed outside a fix run, by hand or by another change. `--in` names the commit that fixed it.
   A call that is Mike's to make (a product or API decision) goes to him as a question before any ruling.
3. **Record it:** `skulkr scour rule <area> <ids…> <fix|dismiss|filed|fixed> --why "<reason>" [--in "<where>"]`. Defects
   sharing one ruling and reason go in one call. It appends to `.skulkr/scour/rulings.jsonl` and commits that file
   alone on the checkout's branch. Commit any TODO entry from step 2 yourself, by explicit path.
4. **Check:** `skulkr scour rule <area>` no longer lists them.
5. **Read the queue for symptoms**, below, whenever bare `skulkr scour rule` ends with a count of queued defects not read.

## Read the queue for symptoms

A reviewer records one defect at a time, with the cause it saw from there. Fixed as written, several defects that one
wrong design makes get a patch each, and the next delve finds the next case. This step finds the shared cause before a
fixer starts.

1. `skulkr scour symptoms` lists every queued defect nobody has read for this, with its recorded cause and the fixed
   defects it recurs from. Read an area's whole list, then across areas, before judging any one.
2. Look for:
   - several defects in one function or file that are each another input the same code gets wrong;
   - code that works out for itself something another part already knows (a regex over source a compiler has parsed, a
     fake that models the real thing, a preview computed apart from its commit, two writers of one format);
   - the same defect in copies of one file, or at each caller of one function;
   - a `recurs` line: the last fix covered one case.
3. Open the code and confirm the cause. Name the one place that would answer for every case, and check with `git log`
   on the file that nobody tried and rejected it. A defect whose recorded cause is where the wrong value first arises
   is not a symptom: most are not.
4. For the symptoms, record one `fix` ruling per cause and area, naming the area's ids together, with a `--why` that
   says what to change instead of patching each: the fixer is handed it as its direction, and the ids as one fix
   (`F7`, its lowest id's number), never split between fixers. Where the cause is too big for
   a fix run, or spans areas, rule them `filed` with one to-do for the cause. A change to public API or to what users
   see goes to Mike first, with the ids left unread.
5. Mark the rest: `skulkr scour symptoms <area> <ids…> --read`, or with no ids, everything still unread in the area.
   Mark only what you read.

A `fix` ruling only puts the defect back in the plan; queueing a fix run (`skulkr scour fix add <area>`) is a
separate step, taken only when asked. Leave pushing to whoever owns the project's `main`.
