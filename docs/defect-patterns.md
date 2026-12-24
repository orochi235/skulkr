# Defect patterns

Eight mistakes in how we build things, each of which kept producing defects in the projects skulkr audits. For whoever
designs and writes the code, and whoever tailors what reviewers look for. Using the list in the pipeline is the P1 entry
in `docs/TODO.md`; nothing there reads this file yet.

1. **We write a second answer to a question the code already answers.**
2. **We store what could be derived,** and the copies get out of step.
3. **We rely on someone remembering.** A new field or case has to be added in several places, and nothing fails when one
   is missed.
4. **We call outside code before our own change is finished.**
5. **We assume there is only one of a thing, and that it is still alive.**
6. **We let the wrong use compile,** or make it the default.
7. **We never say what is out of scope,** so every unusual input is a defect.
8. **We build for the plain case,** and don't ask how a feature meets the states the project already has.

The sections below are the evidence: where each mistake showed up, how many defects it made, and what was changed.

**Keep it current.** Add a row under its mistake when a read of the defects finds a cause, not when it is fixed. A cause that fits none of
the eight is a new mistake: add it. When a project retires
its `[scour]` to-do, fill in the row's Change here in the same piece of work: the to-do is deleted, and this is what
stays. Never delete a row.

**Reading the counts.** They come from two reads, 2026-12-15 and 2026-12-17, of weasel (11,015 undismissed defects at the
second), blits (4,483), and windease (4,396). Most are keyword matches with precision sampled by hand, so take them as
sizes, not tallies. "By hand" means each record was read. Counts overlap between rows and do not add up.

**Did it come back?** Not measured for any row. Nearly every change landed between 2026-12-15 and 2026-12-18, and the
areas have to delve the changed code first. Then re-read the count with the row's filter, and put the answer and its
date in the row. Filters are in the source entries, listed at the end.

## 1. Writing a second answer

Each copy is fixed on its own, and the next case is missed in one of them. **Ask early:** who else works this out, and
can they call this instead?

| Project | Pattern | Defects | Change | State |
|---|---|---|---|---|
| weasel | Sibling functions each ruled on NaN and Infinity for themselves: throw, clamp, or default | 387 | A `number` is finite by contract, checked only where a value enters (`docs/conventions.md`); one `finiteOr` | Done 9ec2c611fe |
| weasel | Pref conditions (`showIf`, `enableIf`) evaluated by more than one walker | 221 | `prefStatusUnder` for data conditions, `withEnableFunctions` for function ones | Done 95149fc51f |
| weasel | Each control worked out when an edit began, what it began from, and what each ending sends | 135 of 207, by hand | One edit object, `createControlEdits`, and one drag driver over it (spec: edit-session) | Done 2026-12-16 |
| weasel | Each path that changes a held or read-only control had its own refusal check | 110 | The hold wraps the callbacks once; one stylesheet for held marks; tests assert on callbacks, not on a list of paths | Done a19460efac |
| weasel | Picking, bounds, ghosts, and export each decided what is drawn, and disagreed with the painter | 80 of 262, by hand | Shared rules, one bounds fold, and a differential test of every reader against the painter (spec: drawn-walk) | Done 2026-12-16 |
| weasel | Shortcut text built separately by each surface | 69 | Mostly shared already; forge's own wording removed | Done 95149fc51f |
| windease | A drop's preview, accept check, focus successor, and commit each predicted the result | 554 by keyword, about half true | The commit runs as a trial and is rolled back; all of them read its outcome (spec: drop-projection) | Done 2026-12-18 |
| windease | No single answer to whether a pane is showing | about 9% of library defects; 101 by `skulkr causes`, 2026-12-19 | `src/showing.ts` answers what shows and why not; each caller names the answers it takes, and lint refuses another reader (spec: showing) | Done 5fff3501 |
| windease | A container's strategy is looked up by each caller in its own order: the host's registry, a supplied one, the last headless layout's, or a cache of the last float (`policyWorld` in `src/move.ts`, `splitDockingFrom` in `src/dnd/DragEngine/tree.ts`, `floatContext` in `src/tear.ts`, `focusLayoutInputs`) | 33, by `skulkr causes`, 2026-12-19 | One lookup, `containerStrategy` in `src/focus/strategy-visibility.ts`; lint refuses a registry read of its own (spec: strategy-lookup) | Done 2026-12-22 |
| windease | A strip seam's limits and steps are worked out by formulas of their own, one set for each resize mode, that must agree with the layout (`src/layout/strip/bounds.ts`, `strip/drag/`); a grid's reach mostly packs a trial instead | 136, by `skulkr causes`, 2026-12-19 | The limits are measured: the seam's own drag is sent all the way and the row laid out again, and the layout overrules the drag (spec: strip-limits) | Done 2026-12-22 |
| windease | Pointer sessions assembled three ways, each ending differently | 60 to 90 | `startPointerSession` owns the end conditions and teardown | Done 2026-12-17 |
| windease | Callers outside the host built strategy inputs themselves and missed parts | 60 | One builder, taking a `LayoutContext` with no optional part; lint refuses the old way | Done f56cf456 |
| blits | Turning a time back into a mix time, written six ways | 83 | One list of the clocks a voice ran on; `test/owners.test.ts` refuses another | Done 2026-12-18, but for the transport's own list |
| blits | The playground modeled the engine's timing a second time (`clip.ts`) | 83, the most of any file | The engine answers through `mix.timing` (spec: timetable) | Done 2026-12-16 |
| blits | CPU and WGSL copies of the same math drifted apart | 51 | Still two copies. Shader tables are keyed by the CPU's types, every entry is compared, and a test fails for a shader block no comparison ran | Done 2026-12-18 |
| blits | The patch context built in four places, so `checkPatch` drove patches its own way | 42 | `checkPatch` plays a real mix; one setting builder; a test refuses another | Done a9fb103f4 |

## 2. Storing what could be derived

**Ask early:** which copy is the truth, and can the other be derived from it?

| Project | Pattern | Defects | Change | State |
|---|---|---|---|---|
| blits | Site demos kept state outside the mix, which a seek back could not rewind | 156, about 70% true | One demo harness: `paint` can draw only what the mix reads, and input has one gate | Done 2026-12-18 |
| windease | A pin held an index that had to agree with the child order | 130 | A pin is a flag, its slot its place in the order; one writer of the order, held by lint | Done 76f2441d |
| windease | Reads mixed the store's true state with its published view | 120 | A computation takes one view, `store.truth` or `store.published`; lint refuses a read off the store | Done 1fa964dc |
| blits | A kept result was not told its source changed, or was published before the work behind it succeeded | 23 of 160 sampled, by hand | One notice for a changed clock, one stamp for a kept result (spec: one-notice-one-stamp) | **Partly built** |

## 3. Relying on someone remembering

A new field, table, or case has to be added to each list, and nothing says when one is missed. **Ask early:** when
someone adds a field here, what fails until they handle it?

| Project | Pattern | Defects | Change | State |
|---|---|---|---|---|
| blits | A seek back restored state field by field, from four lists | 38 of 160 sampled, by hand | Each field declares what a rewind does to it, and a test fails for one that doesn't (spec: structural-rewind) | **Partly built** |
| weasel | Format readers and writers dropped fields with no warning | 108 of 292, by hand | A rule for every field of the model, checked by type, and a sweep that tests the rules are true (spec: format-coverage) | Done 2026-12-16 |
| windease | Strategy wrappers copied the inner strategy's results key by key | 80 | Every geometric field has a kind, complete by type, and one transformer carries them | Done 23dccdb8 |
| blits | Lookup tables each let go of a voice their own way, or never | 50 | One release point, and tests that fail when a table is forgotten. A retire event was rejected: registering is as easy to forget as a line in a list | Done 2026-12-18 |
| windease | A drag keeps its last hover, and whatever can change the answer has to ask for a new sample (`resample` and `refreshHoverGeometry` in `src/dnd/DragEngine/engine.ts`) | 32, by `skulkr causes`, 2026-12-19 | None yet. Nothing in the DOM reports every such change, so sampling each frame of a drag is the likely one | **Open** |
| windease | Replacing a slot's occupant copied some of its state and lost the rest | 45 | `captureSlot` carries everything; a strategy's `renameChild` renames the ids it keeps | Done 2026-12-18 |

## 4. Calling outside code mid-change

**Ask early:** if this callback calls back in, or throws, what does it see and what is left behind?

| Project | Pattern | Defects | Change | State |
|---|---|---|---|---|
| windease | Store events were emitted mid-operation, so listeners could change what was being worked on | 159 of 312 in `src/store` | Transactions: listeners run after commit, and a throw undoes everything (spec: transactions) | Done 2026-12-16 |
| blits | Scratch buffers and module-level context reused across user callbacks | 63 | Buffers and ambient values are borrowed through `src/nest.ts`; a test refuses a new module-level `let`. A `const` array written in place is not covered | Done ebd9ff894 |

## 5. Assuming one of a thing, still alive

**Ask early:** can there be two of these at once, and what does each method do after it has ended?

| Project | Pattern | Defects | Change | State |
|---|---|---|---|---|
| weasel | Cleanup, nested widgets, shared slots, late results, or a second pointer acted on another owner's instance | 120 of 312, by hand | Not one fix: registrations release only themselves, counted holds, an owner stack, a "mine, not nested" query, and two lint rules (spec: ownership-tokens) | Done 2026-12-16 |
| blits | "Dropped", "parked", and "done" tested method by method | 52 | Phase is set and asked in one place; `test/lifecycle.test.ts` lists every public member in every phase | Done 2026-12-18 |

## 6. Letting the wrong use compile

**Ask early:** can the wrong use be made not to compile, or the safe choice be the default?

| Project | Pattern | Defects | Change | State |
|---|---|---|---|---|
| windease | Screen, page, scrolled, and layout positions shared one `Rect` type | 215 | A type for each space, one mapper from the DOM; lint refuses a raw DOM position | Done 2026-12-18 |
| weasel | Float32 paths lost precision far from the origin unless the caller asked for one | 82 | `PathBuilder` picks an origin by default | Done 9517d9df6a |
| blits | Options that exclude each other were optional fields, told apart differently by each reader | 31 | One reader per option set refuses bad mixes; types mark what each form excludes | Done 2026-12-18 |
| blits | Shader rewriting matched names by spelling, without scope | 27 | Generated names avoid the author's own | Done 2026-12-18 |

## 7. Never saying what is out of scope

The fix is a sentence in the docs that reviewers read too. NaN in weasel (section 1) is also one of these.

| Project | Pattern | Defects | Change | State |
|---|---|---|---|---|
| blits | Each unusual object a review thought of became a defect in the copying code | 59 | A written limit on what the engine copies (spec: plain-state) | Done 2026-12-15 |

## 8. Building for the plain case

Found 2026-12-19, reading about 250 defect claims at random: most are a feature that works alone and fails in a state it
was never tried in. **Ask early:** what does this do in each state on the project's list, and in two at once?

Share of undismissed defects whose claim names a state on the list (listings of 2026-12-17). Keyword counts, precision not
checked, and a word like "drag" can name the feature rather than the state, so treat them as rough:

| Project | Defects read | Name a state | The states |
|---|---|---|---|
| windease | 4,644 | 52% | mid-gesture or in a transaction (17%); zoomed, scrolled, turned, or warped (11%); nested or wrapped (11%); focus and keyboard (10%); hidden, collapsed, unplaced, or off the page (9%); pinned, locked, or sticky (8%) |
| blits, `src` and `packages` | 2,976 | 38% | reversed, sought, or replayed (13%); paged, projected, or read from history (12%); not yet started, or already gone (10%); owned or grouped (8%); paused, frozen, or rate 0 (7%) |
| weasel | 7,514 | 36% | mid-gesture or mid-edit (12%); nested, grouped, or cloned (8%); replaced or remounted (7%); hidden, locked, disabled, or read-only (5%); zoomed, rotated, or far from the origin (5%); keyboard and focus (4%); undo (1%); right-to-left and vertical text (1%) |

Each project's `CLAUDE.md` lists its states, to be designed for before a feature is built (2026-12-19). Nothing enforces
that yet: **open**. Two fixes above already work this way, and are the model: blits's `test/lifecycle.test.ts`
(every public member in every phase) and weasel's drawn-walk differential test (every reader against the painter, over
random scenes).

## Where one project's defects gather

- **blits, its own checkers and debugger.** `src/testing*` and `src/engine/mix/debug` hold 421 of the 2,636 defects under
  `src/` (16%), from about 3,200 of its lines (about 5%, counted 2026-12-19). They model the engine a second time, which
  is mistake 1. `checkPatch` now plays a real mix.
- **blits, its demos and apps.** 2,197 of 5,189 (42%), from a little under half the code: no denser than the library, but
  nearly half of what was found and fixed. Area priority is what is meant to hold this down (Mike, 2026-12-19): blits has
  `apps` at 4 and `site.src` at 5. A priority only orders the queues; `skulkr tier '*' <1-5>` sets a cutoff.

## Sources

- The 2026-12-17 read, with example defect ids and the filter or files for each pattern, as first filed: weasel
  `git show 6838d1f4cc`, blits `git show 4e364534a`, windease `git show dd347195`. windease's `TODO.md` keeps its filters.
- The 2026-12-15 read: the specs dated that day in each project's `docs/superpowers/specs/`, and windease's
  `scripts/defect-patterns/`.
- Every defect's kind of bug, in 13 categories: `src/defectCategories.mjs`, shown on Dredge.
- Things that pass every test and are still wrong, found by any means: weasel's `docs/traps/`.
