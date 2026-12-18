---
name: skulkr-onboard
description: Put a repository on skulkr and cut it into areas for scour and nightly rounds. Use on "onboard this repo to skulkr", "set this up for skulkr/scour", "partition this for scour", "recut the areas", or when an area list shows `part1`, `part2` ids.
---

# Onboard a repository to skulkr

`skulkr` means `node ~/src/skulkr/bin/skulkr.mjs`, run from the repository's root. The README's "Adopting it" documents
every setting; "Cutting the areas" gives the reasons behind step 2.

An area is what one reviewer reads end to end, about 1,000 lines. It should be one topic, so a reviewer sees all of
the lighting transforms together. A directory of 100 sibling files cut in filename order gives them K to M instead.

## 1. Measure

List source lines per directory, tests and fixtures left out, and read enough to say what each directory is about. The
project needs restructuring first if any of these holds:

- A directory has more than about 1,250 lines of its own files, so skulkr will cut it.
- A directory mixes unrelated topics, or is a catch-all (`utils`, `misc`, `lib`), whatever its size.
- One file over about 1,250 lines holds several topics.
- One topic's files are scattered over directories that have nothing else in common.

## 2. If it needs restructuring, ask before going on

Stop and ask the user, with the question tool where there is one. Show:

- what is wrong, with figures: "`src/render` has 10,400 lines in 100 sibling files";
- the layout you propose: each new directory, its topic, and its lines;
- what it costs: files moved, and imports, package boundaries, or public paths that change.

Offer restructuring first (recommended), restructuring only the worst directories, and onboarding as it stands, naming
the directories that would then be cut in filename order. Write no config and move nothing until they answer. Skip the
question only if they have already asked for the restructuring, or nothing in step 1 holds.

Once they agree, directories come first, then topic within a directory that is too big:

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

## 3. Write `.skulkr/config.mjs`

`skulkr init` guesses one; `~/src/windease/.skulkr/config.mjs` (TypeScript) and `~/src/perch/.skulkr/config.mjs` (Go and
Swift) are worked examples. Check:

- `partition`: `maxLines: 1000`, `tolerance: 1.25`, and a `maxFiles` the topic directories fit in. `minFiles` is the
  smallest directory that stays an area of its own; a smaller one is read with its parent.
- `chunkBy: 'imports'` reads only relative JavaScript and TypeScript imports. In any other language it does nothing
  useful.
- Leave `saturate.subareas.arms` unset. It cuts areas in path order.
- `gate.command` is the full suite, `['onto', 'test']` where the repository has `.onto/tests`.
- `checks.verify` is a fast check; without one, only the gate tests a fix.
- `rules.reviewer` says which documents define correct behavior.
- `.skulkr/.gitignore` holds `cache/`.

## 4. Check the cut

    skulkr partition        # writes .skulkr/partition.json
    skulkr scour areas      # id, lines, and files of each area

Done when no id ends in `.part<N>` or `_<N>`, no area is over 1,250 lines, and each id names a topic. Otherwise go back
to step 2, unless the user chose to onboard as it stands. If the repository has ledgers already, follow the README on `scour carry` after a recut.

## 5. Commit and register

Commit `.skulkr/`, then:

    skulkr tenants add "$PWD/.skulkr/config.mjs" --read-only   # the service shows it and starts nothing
    skulkr night --dry --tenant <name>                         # the plan, at no cost

`tenants add` also grants the repository's paths in `~/.codex/config.toml`; say so. Stop there: delves, rounds, and
fix runs spend money, so each waits to be asked for.
