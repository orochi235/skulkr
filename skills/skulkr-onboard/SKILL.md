---
name: skulkr-onboard
description: Put a repository on skulkr, cut it into areas for scour and nightly rounds, and offer a first ranking of their priorities. Use on "onboard this repo to skulkr", "set this up for skulkr/scour", "partition this for scour", "recut the areas", or when an area list shows `part1`, `part2` ids.
---

# Onboard a repository to skulkr

`skulkr` means `node ~/src/skulkr/bin/skulkr.mjs`, run from the repository's root. The README's "Adopting it" documents
every setting; "Cutting the areas" gives the reasons behind step 2.

An area is what one reviewer reads end to end, about 1,000 lines. It should be one topic, so a reviewer sees all of
the lighting transforms together. A directory of 100 sibling files cut in filename order gives them K to M instead.

## 1. Measure

List source lines per directory, tests and fixtures left out, and read enough to say what each directory is about. The
project is worth restructuring first if any of these holds:

- A directory does more than one job, or is a catch-all (`utils`, `misc`, `lib`), whatever its size.
- One file over about 1,250 lines holds several topics.
- One topic's files are scattered over directories that have nothing else in common.

Size alone is no reason to split a directory: one that does a single job stays whole however long it is, and step 3's
`chunkBy` cuts it into areas without moving anything.

Then look for a file beside a folder of its own name, `gpu.ts` beside `gpu/`:

    skulkr beside

It needs no config. It takes each source file `git ls-files` lists, in every source extension, and compares its path
less the extension with the directories that hold tracked source. The two are one module, but areas are cut by
directory, so the file is read with its siblings and the folder on its own.

## 2. If it is a mess, offer to restructure it first

Make the offer in a few lines, without a question dialog: what is wrong, in terms of what the code does ("`src/render`
holds the painter, hit testing, and export"), the directories you would make, and what moves. It is an
offer, not a gate: if they pass on it or don't take it up, go on to step 3 with the project as it stands, and say which
directories still mix topics. Move nothing unless they accept or have already asked for it. Restructuring later is fine
too; it is simplest before any area has a ledger.

If they accept, directories come first, then the topics within a directory that does more than one job:

- Read what the files in it do and which call which, and group them by that. Never by name or by size alone.
- Move each group into a subdirectory named for its topic. Split a file that holds several topics.
- Where a directory is a package (Go), a group becomes a package. List the references between files first: groups
  whose references run one way split cleanly; a cycle means a helper belongs in a lower package. Re-exporting the moved
  types from the parent keeps importers unchanged.
- **The moves go in the repository, not in skulkr.** Don't add a setting that maps files to areas: a second layout
  beside the directories drifts from them (Mike, 2026-12-18).
- Update what names the old paths: embeds, package manifests, docs links, and tests that glob or walk a directory. A
  glob that now matches nothing can pass silently.
- Commit the moves on their own, with the full suite green, before the config.

### A file beside a folder of its name

Offer this for every pair `skulkr beside` listed, in the same message as any restructure, and on its own where the
project is otherwise in order: name each pair and what its file would become. Move nothing without their yes. On it, make
one commit in the project's repository:

- `git mv gpu.ts gpu/index.ts` where the file is what the rest of the project imports the module through
  (`__init__.py` in Python, `mod.rs` in Rust). Where the folder has an index already, or the file is one part among the
  folder's others, name it for what it does (`gpu/run.ts`); never overwrite an index.
- In Go, a file moved into a folder changes package. Leave it unless its names belong to that package.
- Move what goes with it: its test, and a stylesheet of its name.
- Fix the moved file's own relative imports (`./a` becomes `../a`, `./gpu/b` becomes `./b`) and every importer that no
  longer finds it. `./gpu` still resolves to `gpu/index.ts` in a bundler and in CommonJS; `./gpu.ts` and `./gpu.js` do not,
  and Node's own ES modules need the full path. Then the other names of the old path, as above.
- Typecheck, and run the full suite, before committing.

If they pass, leave the files where they are, and don't join the two with a setting: say at the end which pairs step 4
found split.

## 3. Write `.skulkr/config.mjs`

`skulkr init` guesses one; `~/src/windease/.skulkr/config.mjs` (TypeScript) and `~/src/perch/.skulkr/config.mjs` (Go and
Swift) are worked examples. Check:

- `partition`: `maxLines: 1000`, `tolerance: 1.25`, and a `maxFiles` the topic directories fit in. `minFiles` is the
  smallest directory that stays an area of its own; a smaller one is read with its parent.
- `chunkBy: 'imports'` cuts a directory over the caps into parts that import each other, each named for its hub file. It
  reads JavaScript and TypeScript imports, relative or under a prefix `aliases` names (`{ '@/': 'src/' }`): copy each alias in
  the project's `tsconfig.json` or vite config that points inside the repository. In any other language such a directory is cut in filename order.
- Leave `saturate.subareas.arms` unset. It cuts areas in path order.
- `gate.command` is the full suite, `['onto', 'test']` where the repository has `.onto/tests`.
- `checks.verify` is a fast check; without one, only the gate tests a fix.
- `rules.reviewer` says which documents define correct behavior.
- `.skulkr/.gitignore` holds `cache/`.

## 4. Check the cut

    skulkr partition        # writes .skulkr/partition.json
    skulkr scour areas      # id, lines, and files of each area

Done when no id ends in `.part<N>` or `_<N>`, no area is over 1,250 lines, and each id names a topic. Otherwise go back
to step 2, unless the project is being onboarded as it stands. A directory that does one job, in a language `chunkBy`
can't read, keeps its numbered parts: say which those are rather than splitting it.

Run `skulkr beside` again, which now says which areas read each pair left. `in one area` is right; `split` wants the move
in step 2. A folder too big for one area stays cut after it, with the moved file read among the folder's own files.

If the repository has ledgers already, follow the README on `scour carry` after a recut.

## 5. Commit and register

Commit `.skulkr/`, then:

    skulkr tenants add "$PWD/.skulkr/config.mjs" --read-only   # the service shows it and starts nothing
    skulkr night --dry --tenant <name>                         # the plan, at no cost

Then see that it arrived. Registering is not enough: a running dashboard that cannot start the CLI keeps serving its old
list. `emilia ls` gives the dashboard's URL (`skulkr/dashboard`):

    curl -si <url>/api/tenants; sleep 6; curl -si <url>/api/tenants   # the first answer can be the list before
    curl -s <url>/api/t/<name>/saturation | head -c 300               # its areas

Both must hold before you say the onboarding is done: the second list names the repository, and its page has its areas.
An `X-Skulkr-Build-Error` header says why the list is an old one; find that cause and fix it, or say plainly that the
repository is not showing yet and why. With no dashboard running, say you could not check.

`tenants add` also grants the repository's paths in `~/.codex/config.toml`; say so.

## 6. Offer a first ranking of the areas

Offer, in a line or two and without a question dialog, to rank the areas by priority, so the first money goes where a
defect matters most. Like the restructure, it is an offer: if they pass, every area stays at 3 and the onboarding is
done, once step 5's check has passed.

If they accept, propose a table of area, priority, and the reason in a few words, and set nothing until they have
agreed to it or changed it. Rank from what the code does, read in step 1, and from git:

- **What a defect costs.** Lost or corrupted data, security, money, and silently wrong output rank above a crash, and a
  crash above a cosmetic fault.
- **How much depends on it.** A parser or a core every other area calls ranks above a leaf.
- **How likely defects are.** Recent churn, a history of fixes (`git log --since='3 months ago' --format=%s -- <dir>`),
  intricate logic, and thin tests all raise it.

| Priority | Give it to |
|---|---|
| `1` | one to three areas at most: each is picked in every round until it settles |
| `2` | the rest of what matters most |
| `3` | the default; most areas, and any you can't argue for moving |
| `4` | low stakes: developer tools, demos, the docs site |
| `5` | last of all, and its delves stop at `saturate.minPasses` passes |

Never propose `off` or a cutoff as part of the ranking: those stop an area from being read at all. If one looks not
worth auditing, say so separately.

Set what they agreed to, leaving out the 3s that need no rule:

    skulkr tier <prefix> <1-5>     # covers the area and every id under it at a dot
    skulkr tier                    # the rules as set

Set a shorter prefix before the longer ones under it, since setting it clears theirs; a 3 under a prefix that isn't 3
does need its own rule. The rules are kept in skulkr's state directory, so there is nothing to commit. Call the ranking
preliminary: it is a guess made before any pass, to be changed once passes show where the defects are. README "Tiers"
has the rest.

Stop there: delves, rounds, and fix runs spend money, so each waits to be asked for.
