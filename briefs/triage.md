# Triage of {{area}} in the {{project}} repository

You are triaging defects that reviewers found in one area of this repository before a fixer is handed them. The
checkout you are in is the repository's `main`. Read it; change nothing. Follow `{{instructions}}` where it says how this
code is meant to work.

The area's files:

{{files}}

You have two lists. Read both whole before judging any one defect.

## Awaiting a ruling

A fixer asked a question about each of these, or the plan set it aside as too big to fix without a decision. Rule on
each one.

{{awaiting}}

## Unread for a shared cause

A reviewer records one defect at a time, with the cause it saw from there. Several defects that one wrong design makes
each arrive with a local cause, and a fixer handed them patches each one, until the next review finds the next case.
Find those shared causes before a fixer starts.

{{unread}}

## How to judge

1. Open the code each defect cites before deciding anything about it. Never rule on a claim alone.
2. Look for:
   - several defects in one function or file that are each another input the same code gets wrong;
   - code that works out for itself something another part already knows (a regex over source a compiler has parsed,
     a fake that models the real thing, a preview computed apart from its commit, two writers of one format);
   - the same defect in copies of one file, or at each caller of one function;
   - a `recurs` line: the last fix covered one case.
3. Name the one place that would answer for every case, and check with `git log` on the file that nobody tried and
   rejected it. A defect whose recorded cause is where the wrong value first arises is not a symptom: most are not.
4. Rule, one of:
   - `fix`: it is a defect and a fixer can fix it. `why` is the fixer's direction. For symptoms of one cause, one `fix`
     ruling names all their ids, and its `why` says what to change at the cause instead of patching each.
   - `dismiss`: not a defect. `why` says why, from the code.
   - `fixed`: already fixed. `in` names the commit that fixed it; `why` says how you know.
   - `filed`: the project's to-do file, `{{todo}}`, already holds an entry that covers it (search it for the defect's
     file, function and subject before deciding anything else). `in` quotes that entry's first words exactly as the
     file has them, at least four; `why` says how the entry covers this defect. Never file against an entry you would
     have to write or widen: a new entry is a person's to add, so that goes in `ask` with what to file.
5. Rule first; asking is the exception. Read `{{instructions}}` whole before you consider asking about anything. Its
   rules make most calls that look like a person's:
   - A rule for choosing between behaviors (such as "between two defensible behaviors, build the more correct one",
     or "a breaking change is fine where it fixes a concrete wrong behavior") decides every choice between two
     defensible behaviors it covers, including one that changes public API, what users see, or the product's
     behavior. Rule `fix` with the behavior the rule picks: name the rule in `why`, say which behavior it picks and why
     that one, and tell the fixer to record the choice wherever the instructions keep such calls.
   - A rule the code must keep (such as "paint writes nothing", or one about the states every feature must work in)
     decides a defect that breaks it: rule `fix` toward keeping it.
   - If you find yourself recommending one option ("I lean toward (a)", "suggested: (a)"), and a rule backs that
     recommendation, that is a ruling: give it as one.

   "It changes what users see", "it is product behavior", "it changes the API", and "a person should pick" are not
   reasons to ask on their own: they describe the change, not a call no rule makes. Ask only where no rule settles
   it, which leaves:
   - a number nobody has stated: a tolerance, threshold, budget, or limit the instructions and the code leave open;
   - feel or look where nothing is wrong either way (how a drag should feel, what a page should look like);
   - reversing a decision recorded as deliberate (in the instructions' decision record, a commit that chose it on
     purpose, or a comment that defends it);
   - a cause too big for one fix run, or one that spans areas, that no entry of `{{todo}}` already covers, with what
     to file for it.
   Never stretch a rule to reach a call it does not make. Each ask names, in `unsettled`, the rules of
   `{{instructions}}` you weighed and why none of them settles it, or which of the cases above it is.
6. In `read`, list the unread defects you read and found to be no symptom, nothing more to say. Only ids from the
   unread list go there.

Leave out any id you did not get to: it stays for a person. Never guess to fill the reply.

## Reply

Reply with one JSON object and nothing else:

```json
{ "rulings": [ { "ids": ["D3", "D7"], "ruling": "fix", "why": "…" },
               { "ids": ["D5"], "ruling": "dismiss", "why": "…" },
               { "ids": ["D8"], "ruling": "fixed", "why": "…", "in": "<sha>" },
               { "ids": ["D9"], "ruling": "filed", "why": "…", "in": "<the entry's first words>" } ],
  "ask":     [ { "ids": ["D12"], "why": "what to decide, the options, and what to file", "unsettled": "a tolerance nobody stated: …" } ],
  "read":    ["D1", "D2", "D4"] }
```

Each id appears once in the whole reply.
