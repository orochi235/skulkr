# skulkr

Nightly blind-pair audits of a git repository. Each night (a *run*, one numbered *round*) takes some areas of the
codebase. Two Claude reviewers read each area without seeing each other's work, a matcher pairs their findings,
Chapman's estimator says how many defects the area still holds, and a fixer fixes what they found on a branch.
The branches merge into one batch, the batch runs the project's test gate, and a green batch fast-forwards
`main`. A record of the round is committed beside the fixes. A dashboard draws the areas, the live runs, and the
rounds so far. `skulkr scour` goes deeper on one area at a time: blind reviews of it until they stop finding new
defects, then a fix run over what they found (see "Scour").

This README is for whoever adopts skulkr in a project or runs it.

## Trying it

You need Node 24 or later, git, and the [Claude Code](https://claude.com/claude-code) CLI, logged in: by default every
model call is a `claude -p` job (see "Agents" for Codex). By default each job runs on the machine you start the round from (see "Runners").

    git clone <this repository> skulkr && (cd skulkr && npm link)   # puts `skulkr` on PATH; there is nothing to build
    cd ~/src/myproject
    skulkr init                 # writes .skulkr/config.mjs, guessed from the repository; read it and fix what it got wrong
    skulkr partition            # writes .skulkr/partition.json; check the areas look like units worth reading together
    skulkr night --dry          # the plan a run would make, and nothing else
    skulkr night --areas 1      # one real round of one area

A real round spends money and moves your local `main`. Reviewers and matchers only read, but each area's fixer
runs with permissions bypassed (in a clone of its own, never your checkout), and a batch whose test gate passes
fast-forwards local `main` and pushes it (`git: { push: false }` keeps it local), unless `main` already held unpushed commits skulkr did not make. `--no-merge` leaves `main` alone, and the batch branch for you to read.
The config `init` writes caps a run at $40 list price, 4 areas a round.

For guided fixes in a managed Codex session, check write access to the tenant's
Git metadata, worktrees, and Skulkr state during onboarding. If those paths
need approval, save a narrowly scoped approval for the guided commit command
on its first use. This covers later batches and tenants served by the same
Skulkr installation. [Guided drive setup](docs/scour.md#managed-codex-sessions)
describes the command and its approval prefix.

## Adopting it

```js
// .skulkr/config.mjs
export default {
  name: 'myproject',                 // node tree names (myproject-skulkr-r1 …) and the default state directory

  partition: {
    roots: ['src', 'packages/*/src'], // where areas are cut from; `*` matches one path segment
    extensions: ['ts', 'tsx', 'js'],  // what counts as source
    exclude: [/\.test\./, /(^|\/)fixtures\//], // regular expressions a source path must not match
    maxFiles: 50,                     // an area holds at most this many files
    maxLines: undefined,              // and, when set, at most this many lines (a longer file is an area alone)
    chunkBy: 'path',                  // a directory over the caps is cut in path order; 'imports' keeps files that import each other together
    aliases: {},                      // import prefixes 'imports' follows besides relative paths: { '@/': 'src/' }
    minFiles: 10,                     // a smaller subdirectory is read with its parent's own files
    tolerance: 1,                     // how far over the caps a directory may go and stay whole (1.25: a quarter)
    areaId: (dir) => dir.replace(/\//g, '.'), // an area's id from its directory
  },

  gate: {                             // how a batch is tested before main moves
    name: 'test',
    command: ['npm', 'test'],         // `{ref}` anywhere in it is the batch branch
    cwd: 'batch',                     // 'batch' runs it in the batch's worktree; 'root' in the main checkout
    progress: { tests: '' },          // its parallel runs, by the prefix of their `onto: progress` log lines (dashboard)
    outcome: {},                      // per run, the word of its closing `<word> passed|failed` log line; else the gate's own result
    jobs: {},                         // per run, a regex on its runner jobs' task names; a run without one takes the rest
    labels: {},                       // per run, its name on the dashboard; a run without one shows its key
    failPrefix: undefined,            // what starts each failure line in its log (weasel's 'fleet-fail:'); unset, onto's 'onto: fail ' where the command runs onto, else failures are not read
    blame: null,                      // or (logText, step) => paths: what a failed step's output blames; see "Verify and repair"
    fit: null,                        // or ({ root, tree }) => what it committed, or null: fits the batch to a check it fails only by a cap, before each gate
  },

  checks: {                           // what the default fixer brief tells the fixer to run
    test: 'npx vitest run <file>',
    typecheck: 'npm run typecheck',
    lint: 'npm run lint',
    tally: {                          // how the fixer's stream shows those checks, for its progress (regex sources)
      test: String.raw`\bnpm test --.*?\s(\S+\.test\.ts)\b`, // runs one test file (group 1)
      testPath: String.raw`\.test\.ts$`,  // a committed path that calls for its test file to be run
      lint: String.raw`\bnpm run lint\b`,  // a lint run (group 1, if any, the part it lints)
      lintOf: null,                   // a committed path that calls for a lint (group 1 its part)
      final: String.raw`\bnpm run typecheck\b`, // the last whole check, always expected
    },
    verify: {                         // what skulkr runs itself on each fix; see "Verify and repair"
      command: 'npx vitest related --run --maxWorkers=4 {files}',
      repair: null,                   // or { command }: checks a repair of a failing verify; see "A repair's verify"
      gui: null,                      // or { probe, command } for tests that need a GUI node
      env: {},                        // exported before every verify command and the probe, e.g. { CI: '1' }
      timeoutMin: 20,
    },
    environmental: [String.raw`^alpo: serving \S+ source from `], // a failing verify log matching one isn't the branch's
  },
  rules: {                            // Markdown added to the default briefs
    reviewer: 'A finding about generated code under `gen/` is not a defect.',
    fixer: 'Every fix that a user could notice gets a changelog line.',
  },
  briefs: { fixer: './audit/fixer.md' }, // or replace a brief outright (paths from this file)
  review: { preload: true },          // the default: each reviewer's prompt carries its area's files

  record: {
    dir: '.skulkr',                   // round-<N>/, partition.json and landed saturation ledgers are committed here
    formerDirs: [],                   // where the record was before it moved, for readers of its git history
    ledger: null,                     // or { path, section, row({ round, date, areas }) }: a table row per round
    trailer: '',                      // lines ending the record commit's message
  },
  naming: { prefix: 'audit', batchPrefix: 'batch' }, // audit<N>-<area>, batch/<date>-audit<N>
  // naming.batch: 'rounds/r{round}-{date}' names batch branches whole instead; it must hold {round}
  git: { main: 'main', remote: 'origin', push: true }, // push: main goes to remote once a green round lands

  setup: {                            // readying a node tree for a fixer
    prelude: '',                      // a shell line before every job (weasel's selects its Node with nvm)
    install: { lockfile: 'package-lock.json', command: 'npm ci --no-audit --no-fund' }, // or null
  },

  runner: 'local',                    // or 'onto', a module path exporting createRunner(cfg), or a runner object
  agent: 'claude',                    // or 'codex', or { review, match, fix }; see "Agents"
  localFix: { enabled: false, slots: 2 }, // fixers and repairs on this machine, as the starting account ("Local fixers")
  local: { enabled: false, agents: 6, override: {} }, // every job on this machine, nothing pushed ("Local mode")
  nodes: {
    list: [],                         // nodes jobs are offered to; the local runner's is ['local']; unused under onto
    local: null,                      // or { name, from: '00:00', until: '09:00', fixers: false }: a node usable only in a window
    noFixers: [],                     // nodes fixers never run on
    reviewSlots: 6, fixSlots: 2,      // jobs at once per node; 6 each for a fleet runner; local reviews default to local.agents
  },
  concurrency: { review: 18, fix: 18 }, // jobs at once across the fleet, under a runner that places them (onto)
  claude: {
    configDir: undefined,             // CLAUDE_CONFIG_DIR for every job; unset, the CLI's default account
    denied: [],                       // tools refused to every job; local mode adds WebFetch and WebSearch
    models: { match: 'haiku', ledgerMatch: 'opus' }, // per role (review, match, fix); unset takes what the job's settings give; ledgerMatch: see "Scour"
    effort: {},                       // per role, `--effort`; unset likewise
    settingSources: 'project,local',  // `--setting-sources`: the node account's own settings stay out; null omits it (the kill guard loads either way, see "Agents")
    cacheTtl: { review: '5m', match: '5m', fix: '5m' }, // per role, the prompt cache's lifetime; unset takes Claude Code's default
    timeoutMin: 45,
  },

  areasPerRound: 16,
  maxUnmergedRounds: 0,               // stranded rounds allowed before a new one waits (see "Stranded rounds")
  budget: { review: 8, match: 1, ledgerMatch: 3, fix: 15, scanVerify: 3, scanProve: 5, capUsd: 160, areaCapUsd: undefined, areaGuessUsd: 10, nightUsd: undefined }, // list-price dollars; areaCapUsd, when set, caps a run at that much per area in place of capUsd
  lmstudio: { baseUrl: 'http://localhost:1234/v1', model: undefined, bundleTokens: 32_000, passes: 3, concurrency: 1, timeoutMin: 20 }, // the model `skulkr scour scan` asks (docs/scour.md "Scan"); SKULKR_BASE_URL and SKULKR_MODEL override the first two
  schedule: { startAt: '23:00', stopAt: '07:00', continuous: false }, // the service's start; when a scheduled or continuous run stops dispatching
  early: { share: 0.5, left: 0.25, coresFree: 0.5 }, // or null; see "Early landings"
  conflicts: { repair: true },        // a conflicting branch gets a repair job; see the "batch" step
  keepNights: 30,                     // run directories kept; see "Where things go"
  state: undefined,                   // default ~/.local/state/skulkr/<name>
  sweep: null,                        // an extra check beside the reviews; see "A sweep"
  saturate: { max: 40, sources: ['codex'], stopNextNew: 0.2, matcher: 'claude' }, // `skulkr scour`; see "Scour"
  icons: null,                        // the map's area icons; see "Area icons"
};
```

Every command finds the config through `--config <file>`, else `SKULKR_CONFIG`, else `.skulkr/config.mjs`, then
`skulkr.config.mjs`, in `--root`, `SKULKR_ROOT`, or the working directory. A config in `.skulkr/` resolves its relative
paths from the project's root. `.skulkr/` is the project's own skulkr state, committed; its `.gitignore`, which `init`
writes, keeps out `cache/` and never a job's `in/` or `out/`, since onto syncs a job's tree by `git ls-files`. The project root is the main worktree of the repository holding
the config, unless the config's `root` or `--root` says otherwise. `skulkr config` prints the resolved config.

**Briefs.** The shipped briefs in `briefs/` are generic and fill `{{project}}`, `{{rules}}`, `{{test}}`,
`{{typecheck}}`, and `{{lint}}` from the config, beside their own variables (`{{round}}`, `{{area}}`,
`{{commit}}`, `{{files}}` (each with its line count, marked `changed this week` where a commit of the last seven days changed it), `{{out}}` for a reviewer; `{{source}}` for a fixer; `{{attempt}}`, `{{command}}`,
`{{failures}}`, and `{{log}}` for a repair). A project's own brief may use the
same ones. The reviewer brief's closing `<!-- done: … -->` line, its `## Files read` section, and the fixer
brief's `tally:` line are read back by the pipeline, so a replacement must keep them.

### Cutting the areas

The process to follow when adopting any project (Mike, 2026-12-06, from adopting blits); the `skulkr-onboard` skill walks
an agent through it. An area is what two
reviewers each read end to end, so its size sets what a pass costs and finds; scour's first read of the arms favors
about 1,000 lines ("Subareas").

1. **Measure areas in lines, not files.** `skulkr partition` reports files per area. blits' first cut, 50 files an
   area, left areas of 10k lines where `src/` was one flat directory of long files.
2. **Fix the project's directories first.** Areas follow directories, so a flat tree cuts into arbitrary runs of
   names. Where one directory holds dozens of unrelated files, propose reorganizing the project by topic (the
   owner's call, and a change to their repository) before tuning the cut: folders give the areas their names. The
   `skulkr beside` lists each source file beside a folder of its own name (`gpu.ts` beside `gpu/`), one module the
   partition can read in two areas; move the file into its folder, the owner agreeing. The
   config has no setting that assigns files to areas, on purpose: a second layout beside the directories would drift
   from them (Mike, 2026-12-18, from adopting perch).
3. **Cap both:** `maxFiles: 10`, `maxLines: 1000`, `minFiles: 3`.
4. **Set `chunkBy: 'imports'`**, so a directory still over the caps splits into parts of files that import each
   other, each named for its hub file (`core.history.seek.restored`) rather than numbered. It reads
   JavaScript and TypeScript imports: relative ones, and those under a prefix `partition.aliases` names
   (`{ '@/': 'src/' }`), without which a project that imports by alias is cut as if nothing called anything. In another language, split the directory if it does more than one job; one that
   does a single job stays whole and is cut in filename order.
5. **Keep ids short.** An `areaId` that drops grouping levels (blits: `src/engine/lanes` → `core.lanes`) reads
   better; skulkr refuses one that gives two directories the same id.
6. **Raise `areasPerRound` to match.** blits went from 4 to 16 when its 25 areas became 133.
7. **Recut between runs.** Each command computes the areas from the config when it starts, so a run started before
   a recut keeps the old areas, and a later command naming one of them fails. After a recut, `skulkr scour carry`
   and `skulkr scour split` move any ledger whose files changed areas.
8. **Rank the areas, if the owner wants to.** A first guess at priorities, by what a defect in each would cost, sends
   the first passes where they matter ("Tiers"). The owner agrees to it before any is set (Mike, 2026-12-18).

## A run

`skulkr night` runs one round. Several may run at once, each with its own flags; a run's id is its round number.
Each step prints one line as it completes (`review 3/16 …`).

| Step | What happens |
|---|---|
| plan | Areas come from the partition, less every area a live run holds. The round number is one past the highest used by a `<record.dir>/round-<N>/` directory, the ledger's text, a branch named `audit<N>-…`, or a run's claim. The run claims it by creating `runs/<N>/`; if another run got there first it takes the next. Planning holds `plan.lock`, so two runs starting at once never pick the same area. |
| freeze | A detached worktree at `main`'s tip, `.worktrees/audit<N>-frozen-night`. That sha is the round's commit. |
| sweep | Only with `--sweep` and a configured sweep: one job at the frozen commit beside the reviews; its findings go to one fixer. |
| review | Per area, two reviewer jobs from the frozen tree with the reviewer brief and the area's file list, and with `review.preload` (the default, adopted 2026-11-22 after round 72's trial: 6.5% cheaper, a third of the turns, overlap not up) every listed file's contents, so a reviewer need not open them; B then starts 30 seconds after A, to read A's cached prompt. Preloading needs a review agent that takes its prompt on stdin (Claude's does; Codex's reviewers read the files themselves). Reviewers may read, search, and run `git log/show/diff/blame`, and write only `.skulkr/out/`; their shell stays in the tree's root (`CLAUDE_BASH_MAINTAIN_PROJECT_WORKING_DIR`), since that write rule is relative to the working directory. Each lists the files it read; its stream goes through `src/progress.mjs`, so the runner shows how many of the area's files it has opened. |
| match | One job per area pairs the two lists (the matcher brief); the pipeline keeps only one-to-one pairs and computes the estimate. |
| fix | Per area with findings, one fixer job, permissions bypassed, in the node's synced tree. It first commits the synced tree and checks it hashes to the frozen commit's tree, installs if the lockfile changed (an install that fails stops the job before the model runs, leaving `install.log`), then hands back its commits as an mbox. |
| verify | Per fixer with commits, the config's `checks.verify` over the files they changed, run by skulkr, never read from the fixer's report; see "Verify and repair". |
| repair | Per area whose verify fails, up to two repair jobs on its commits, each verified again; an area still failing is left out of the batch. |
| patch | Each mbox is applied with `git am` onto `audit<N>-<area>` at the frozen commit. One that does not apply is reported and left out. |
| batch | Every branch merges into `batch/<date>-audit<N>` (a worktree), then every branch an earlier round left out. A merge that meets another git's lock (`index.lock': File exists`) is retried after 0.5, 1 and 2 seconds. A branch that conflicts gets a conflict repair (`conflicts: { repair: true }`, the default; it needs `checks.verify`): its merge is redone in a worktree beside the batch's (`batch-<date>-audit<N>-conflict`) with git's markers left in and committed as one commit, and a repair job (`briefs/conflict.md`, or the config's `briefs.conflict`) is given that commit on the batch's tip, with what each side changed in the conflicting files, told to resolve the markers keeping both sides' intent. A conflict confined to Markdown files skips the job: `git merge-file --union` keeps both sides' lines, and the merge commit carries a `Union-merged: <paths>` trailer (also noted in `<state>/scour/union-merges.jsonl`), so `git log --grep '^Union-merged:'` lists each for review, since a union can keep a duplicated or contradictory line (2026-11-30). Its commits are verified as a repair's are, over every file the merge changes, the batch's tip standing in for the frozen tree; passing, the branch is merged with that resolution, its outcome reading `merged after a conflict repair` and its `area.json` holding `conflictRepaired: true`, and a batch rebuilt later in the round reuses the resolution while it still applies. It starts only under the dollar cap (see "Limits"), and an early landing tries none. A branch whose conflict repair fails or does not start is left out as before, its why ending `; its conflict repair failed` or `not started`. One that still fails is left out, its outcome reading `left out: merge conflict in <paths>` or `left out: merge failed: <git's message>`, and recorded in the state directory's `left-out.json` until `main` holds it or the branch is deleted; the map gives each run `leftOut`, an `{ area, round, why }` per branch its log says was left out, and fails that area's patch step with the why; a `batch: <branch> merged after a conflict repair` line later in the log takes it back off, as does the branch being merged into `main` or its round's batch branch outside skulkr (by hand, after a red round), which the map reads from git: the lane's patch step is then done with `resolved` saying how, and the branch is gone from the run's and the map's `leftOut`. The round's record is committed there. Then the run waits for `merge.lock`, held by one run at a time from its gate through `main`'s fast-forward; holding it, it runs the preflight where one is configured (see "Preflight"), merges `main` in if another run has landed meanwhile, waits its turn in the fleet queue (step `fleet-wait`; see "Continuous rounds"), and runs the gate on the tip. |
| merge | Green: local `main` fast-forwards to the batch and, with `git.push` (the default), is pushed to `git.remote`; a push that fails is reported and leaves `main` where it is. Where `main` was already ahead of `git.remote`'s before the landing, with commits skulkr did not make (any commit, merges aside, changing a path outside `record.dir` or changing the config file; a ruling committed straight onto `main` is skulkr's), the push is held: `main` still fast-forwards, and the report reads `held the push: main was <N> commits ahead of origin/main before this landing that skulkr did not make (<shas>)`, so someone's deliberately unpushed work is never published by a landing. `main` is pushed as before where it was even with the remote's, which is fetched first. Every landing that pushes takes this path: rounds, early landings, scour fix runs, guided `--land`, the drain, and `scour land` (weasel, 2026-12-24). The branches are deleted. The project's hooks run with `SKULKR_GIT=1`, as for every commit and merge skulkr makes, so a hook can leave its landings alone, as onto's install hook does (2026-12-23). If `main` moved during the gate, it is merged in and lands without gating again: each side passed a gate alone, and the rare break between them is cheaper to fix than a gate per move. Only a merge that conflicts rebuilds the batch and gates it again, up to twice. A `main` that moves after that last catch-up, as a ruling committed during the landing does, takes the batch as a merge commit rather than a fast-forward, `main merged the batch at <sha>`; one that conflicts then leaves `main` as it was (2026-12-03). A red gate whose log names no failure (its `gate.failPrefix` lines) crashed or was killed rather than failed, and runs once more first. Red: a capstone repair cycle (see "Verify and repair"), and the gate once more, with another cycle while each leaves fewer failures. While a cycle's repairs run, the run gives up the merge lock if another landing is waiting for it (each waiter announces itself in `<state>/merge.lock.waiting/`), saying `capstone: gave up the merge lock to <who> while repairing`: any landing may take it until the repairs end, and from then this run takes it ahead of every landing that never gave it up (its claim sits in `<state>/merge.lock.next/`), and its rebuilt batch merges in whatever landed meanwhile (2026-12-06). Still red, the batch worktree and its branches stay, and the report names them and what was tried. |

The record, in `<record.dir>/round-<N>/`: per area `files.txt`, `A.md`, `B.md`, `match.json`, `fix.md` and
`area.json` (counts, estimate, the previous pass's estimate this one tests, findings in files changed since, fix
commits, tokens and cost); `usage.jsonl`, one record per job; and `README.md`, the round's table, with each area's cost per file and the round's per area and per file. The partition
file is regenerated from the batch's tree, so it holds what landed on `main` while the round ran, and the ledger, when
the config names one, gets a row.

| Flag | Default | Does |
|---|---|---|
| `--areas K` | `areasPerRound` | areas this run |
| `--only a,b` | | these areas, ignoring the pick order; refused if a live run holds one |
| `--nodes a,b` | | only these nodes |
| `--dry` | | print the plan and stop |
| `--no-merge` | | leave `main` alone even when the batch is green |
| `--trial preload` | | beside each area's pair, run a second pair of the other kind (reading its files itself where the area's pair preloads them, and the reverse), recorded only at `<night>/trial/<area>.json` for `skulkr trial` to compare: cost per review and overlap. The area's own pair alone feeds the fix and the record |
| `--anyway` | | start even though stranded rounds hold new ones back (see "Stranded rounds") |
| `--sweep` | | run the configured sweep too |
| `--scheduled` | | stop starting areas at the first `schedule.stopAt`; the service passes it to the runs its schedule and continuous mode start, and a run started without it has no deadline (2026-11-25) |
| `--fix-only [a,b]` | | a fix-only round for these areas, or every area with open findings; see "Carried findings" |
| `--local` | `local.enabled` | local mode: nothing leaves this machine but its model calls; see "Local mode". Any command takes it, so `skulkr config --local` prints the config as local mode runs it |
| `--local-fix` | `localFix.enabled` | run fixers and repairs on this machine, as the account that started the run; see "Local fixers" |
| `--resume N` | | pick round N back up, reusing every job whose result came home; with `--scheduled`, it stops starting areas at the first `schedule.stopAt` after the resume. Under the plan lock, it leaves out the areas a live run holds. A round lands once: when its status or `summary.json` names a `landed` tip (set once `main` fast-forwards, with the areas it carried) that `main` still holds, it resumes nothing and says the round already landed. The record an earlier attempt committed on the round's batch is no earlier pass of its areas |
| `--cap-usd N` | `budget.areaCapUsd` × `--areas`, else `budget.capUsd` | list-price dollars the run may spend |
| `--budget-review`, `--budget-match`, `--budget-fix` | `budget.*` | each job's `--max-budget-usd` |

**Which areas.** Never-audited areas go first, in partition order. Then the due ones, by the defects their last
pass left, corrected (see "Calibration"), in whole defects; an area whose files changed since counts at least 1, so
code changed under a zero estimate still competes. Ties go to the most lines changed since the last pass, then to the
longest since that pass (`rankOf` and `pickAreas` in `src/rounds.mjs`). An area is *settled*, and skipped, when its depletion
fit (see "Depletion") says that, at the 95% bound, it holds under one defect a pass could find and a next pass has
under a 5% chance of finding any, and no lines of its files changed since its last pass, that pass's fixes aside
(2026-11-25; it was two passes that each found at most one). What is due comes only from the `area.json` files of earlier rounds and
git: on disk, and on batches `main` has not merged, less those of a round abandoned for good (its latest night holds an
`abandoned` file); the rounds chart marks a round read from a batch `pending: 'unmerged'`. An area a live run holds, or an unmerged `audit<N>-<area>` branch, is skipped, and the map's queue numbers skip it
too.

**Tiers.** `skulkr tier <prefix> <1-5|off>` sets an area's priority, 1 highest and 3 the default, and `skulkr tier`
lists the rules (2026-11-28; five priorities in place of `pin`, `normal` and `low` from 2026-12-06, those words still
taken as 1, 3 and 5). A prefix covers itself and every id under it at a dot (`diagram-formats` covers
`diagram-formats.drawXml`, not `diagram-formatsx`), and an area covers its scour subareas (`apps.site` covers
`apps.site_1`, which a rule can also name alone; 2026-12-03), so a rule outlives a recut partition; the longest
covering prefix wins, and the default stays as a rule only where it overrides a shorter one. A priority and ignoring
are apart (2026-12-07): `skulkr tier <prefix> off` ignores the areas and `on` takes that back, each keeping their
priority, and setting a priority leaves an ignored area ignored, so an ignored area's priority can be set and holds once
it is taken back. A rule holds either or both (`"2"`, `"off"`, `"off 2"`, or `"on"`, which overrides a shorter
prefix's `off`), each part resolved by its own longest covering prefix. Setting a prefix cascades: the rules under it
lose that part, priority or stance, so every area it covers takes it (2026-12-06; the dashboard's group priority sets
the group's prefix). Rounds, `scour run`, and
the fix queue all take areas by priority first (a bump still goes ahead in the scour queues). Beyond that order:

| Priority | Rounds | `scour run` over the partition |
|---|---|---|
| `1` | picked first, and in every round until it settles | first |
| `2`–`4` | in priority order, then the order below | in priority order, then `--by`'s |
| `5` | after every other area due | after every other area, and a delve stops at `saturate.minPasses` passes |
| `off` | never | never |

**The cutoff.** `skulkr tier '*' <1-5>` ignores every area whose priority is past it: at `3`, priorities 4 and 5 are
`off` to rounds, `scour run`, and the fix queue, as if each had its own `off`, and `5` clears it (Mike, 2026-12-11). It
is stored as the rule on `*` and changes no area's own rule, so an area's `on` takes it back from under the cutoff, and
the dashboard's topbar sets it with its "Run up to" slider.

The dashboard sets a priority with a five-stop slider in an area's and a group's detail panel, beside Ignore (`off`),
the slider live on an ignored area too, and its maps shade by priority under the `priority` lens.

Areas named on `scour run`'s command line, and `scour delve <area>`, ignore tiers. The rules live in
`<state>/tiers.json` as `{ prefix: level }`, beside `limits.json`, so setting one commits nothing; a `pins.json` from
before tiers is read as priority 1 rules until the first write. `skulkr pin <area>` and `skulkr unpin <area>` are
`tier <area> 1` and `tier <area> 3`. Pinned (priority 1) areas are picked within `--areas`, in the order below among
themselves; one a live run or an unmerged branch holds waits as any other does. A real round's plan unpins each pinned
area that has settled and says so (`unpinned <id>: settled`); a dry plan marks the pinned picks `(pinned)` and other
picks off the default `(priority N)`. The map gives a pinned area `pinned: true`, one off the default `priority`, and an
off one `tier: 'off'` beside any priority it keeps; the dashboard draws a pin in a
pinned cell's bottom-right corner, at the queue number's size and left of it, washes each cell to gray by its priority (keeping
100, 90, 75, 55, and 30% of its color for 1 to 5; Mike, 2026-12-07) and an off one nearly all the way, and gives the area panel a pin toggle and a line naming its priority or `off`.

**History follows files.** A pass belongs to the files it read (its `files.txt`, also `files` in its `area.json`),
not to its area's name, so a recut partition keeps what was learned. An area inherits every pass that read any of
its files now, with a *share*: the part of that pass's files the area holds. The pass's Chapman estimate and its
"left" are scaled by that share, so a pass split across two areas is counted once between them, and a renamed area,
holding all of its pass's files, keeps its whole history. An area counts as audited only once passes have read at
least half its files now (`COVERED` in `src/rounds.mjs`); below that it queues as never audited, its inherited
passes still shown. An area's passes of one round count as one pass, its left the sum of theirs by share and its fixes
all of theirs; and only a round whose passes read at least half the area's files (a *covering* round) stands for it:
its last covering round is its "last pass" for the queue, staleness and settling, so a later pass that held one
boundary file of it neither replaces its estimate nor tests it. The map gives each area that pass as `last`, drawn as
one pass and corrected, and the dashboard's "left after round N", shading, heat scale and totals read it.
It also gives `lastByRound`: what `last` was after each round that changed it, `{ round, left, leftCorrected }`
(`pass` naming the round the figure comes from where that is an earlier one, `leftCorrected` left out where it equals
`left`), none before passes had read half the area's files. Every entry is corrected by today's calibration, not the
one that held then. The dashboard's round picker shows the map from it.

A recut area takes its files' history with it, so it starts with an estimate and never shows as unaudited. The map's
`recuts` lists, for each recorded round whose `partition.json` added an area to the round before's, the areas it added
and those it took their files from (every part, where a directory was cut into one more), named as the partition now
holds their files. The dashboard flashes them as the round picker reaches that round.

**Stale estimates.** An area whose files changed since its last pass carries `staleLines` in the map: lines added
plus deleted in those files (`git log --numstat`, merges left out) by every commit since the pass's commit but that
pass's own fixes. The plan prints it, the queue weighs it, and the dashboard fades the area and says how much of
"≈ left" sits in such areas. Each commit's counts are cached in `~/.cache/skulkr/<name>/churn.json`, so a map
rebuild asks git only about commits it has not seen.

**Calibration.** Chapman's estimate assumes the two reviewers find defects independently; two runs of one model
are positively correlated, so "left" runs low. `src/calibration.mjs` checks it against what happened: for each pair
of consecutive covering rounds on one area (provisional ones skipped; see "History follows files"), what pass k left against the distinct defects pass
k+1 found, scaled by pass k+1's share as "left" is by pass k's. The pooled factor, found over predicted, is taken
overall and by pass k's shared count (0, 1–2, 3 or more); a pass's corrected left is its left times its bucket's
factor, or the overall one while the bucket has fewer than 5 pairs, never under 1. What pass k+1 found is a lower
bound on what pass k left, since pass k's fixes came in between, and it counts defects added since; each pair's
`lines` (lines of the area's files changed between the two passes, pass k's fixes aside) says how much changed.
Neither is corrected for. Every figure is recomputed from the records on each map build: the map carries
`leftCorrected` on each pass and a top-level `calibration` with the pairs, the factors, and a per-round series of
predicted, found, and the running factor.

**Depletion.** Each pass finds some fraction of what an area holds and its fixer removes what it fixed, so an area's
passes find fewer as it empties (a removal, or depletion, model; `src/depletion.mjs`). An area's *run* is its latest
covering rounds with its file list as it is now and no lines of its files changed between one and the next but their
own fixes; each round counts the defects its fixer fixed, listed or extra (else its distinct findings), by its share.
The rate `p` a pass finds defects at is fitted once over every area's run of two or more rounds, and each area's run is
then fitted at that rate by maximum likelihood: `n0`, what the area held before its run, `left`, what it holds now,
`leftUpper`, the 95% profile-likelihood bound on that, and `next`, the chance a further pass finds at least one at the
bound. Its assumptions run its numbers low: two runs of one model miss the same defects, so `p` is an average over
easy and hard ones, and a fix can add a defect the model does not count. The map gives each area with a run
`depletion` (`{ rounds, n0, p, left, leftUpper, next }`, or `unbounded` where its finds do not fall) and a top-level
`depletionP`; the dashboard's area panel shows it (2026-11-25).

**Reuse and holds.** A reviewer whose area, file list, and commit match a finished review of an earlier run (a
stopped round, say) is not run again: that review is copied in, and the log says so. While any gate holds the fleet
queue, no run starts a new review, since a gate is a suite-sized fleet run that new reviews would crowd;
reviews already running, fixers, and verify steps go on.

**Limits.** Each job's model is stopped at `claude.timeoutMin` and the runner stops the job ten minutes later, so
what it wrote still comes home. A run started with `--scheduled` starts no new area after `schedule.stopAt`; none starts one when what it has spent, plus
what each running area has left of its expected cost, plus one more area would pass the dollar cap, an area being
expected to cost the mean of this run's finished areas (`budget.areaGuessUsd` before any has), nor once a stop is requested. A resumed round's area is expected to cost only what it had not spent before the resume, and one whose every model job came home, to be reused, costs nothing and starts past the cap and `schedule.stopAt` (2026-11-25); a fix-only round's fixers start under the same checks. While the sweep's fixer runs, what it may still spend (`budget.fix` less its spend so far) counts as spent. A capstone repair starts only while no stop is requested and what the run has spent, plus `budget.fix` for it and for each repair started before it, stays within the cap; a branch whose repair does not start is left out, as one whose repair failed is. An area whose reviewers ran always gets its matcher and fixer. Where skulkr picks
nodes (a pinned run, or a runner that does not place jobs), a node the runner reports unavailable is skipped, and a
dispatch a node refuses moves to another node and keeps that one out for `nodes.refusedCooldownMin`. Under a placing runner a refused job is launched again each minute, up to 120 times; a run with pinned nodes retries as each node's cooldown ends, for the same two hours. Then the job is given up, and a refusal after a stop request is not retried.
A model job the account's usage limit stopped partway is parked, then run again, whole, once the limit resets (the time its
refusal names, Claude's `resets 6:30pm` or Codex's `Try again at …`, else 15 minutes on), unless the run is stopped or past its `schedule.stopAt` first (2026-11-24). Nothing launches while it is parked (Mike, 2026-12-24; from 2026-12-18 it tried every 15 minutes). The job gives back its slots, and its delve or fix run keeps its lease and lane, so a drain starts no other in its place. A stop, a deadline, or `scour halt` ends it at the next look, within 30 seconds; a job that would park under the merge lock is given up instead. A limit that lifts early is not noticed: halt the run and queue its area again.
A job that failed before its model started is launched up to three times; one whose model started (it writes
`started` first) and left no `exit` was cut off mid-run and is never launched again, since it was paid for.
`<state>/limits.json` (`{ "review": n, "fix": n }`) changes the slots per node, or under a placing runner the jobs at
once, and with them how many areas a run keeps going at once, for runs already going. An area keeps its place until
it finishes, except under the local runner, where it gives its place up once its pair has reviewed and matched, so the
next areas review while this one's fixer and verify run, and the fix slots alone bound the fixers (2026-11-24). The local
runner's 6 review slots keep three areas reviewing at once, since a reviewer waits on the model rather than the machine;
its 2 fix slots stay low because a fixer's verify runs the project's tests (2026-11-24).

## Verify and repair

A fixer runs checks of its own, but chooses which, and reads their verdict itself. skulkr does not take its word:
with `checks.verify` set, it runs the project's verify step itself on what each fixer committed.

| Part | What happens |
|---|---|
| `command` | Runs at the end of the fixer's own job, after the model exits, on the committed tree (uncommitted edits are dropped first). `{files}` is the files the fixer's commits changed; `{related}` is the same as one `--related=<file>` each; `{base}` is the commit they changed since. Bounded by `timeoutMin` (default 20). |
| `gui` | `{ probe, command }` for tests that need a node's GUI session. `probe` runs beside `command` and prints the test files the GUI part would run, one a line; when it lists one, or fails, `command` runs in an `onto do --gui` job: where the fixer's or repair's job sends its verify to the fleet, the probe runs first and `command` starts beside the plain part, its verdict under `.skulkr/out/gui/`; otherwise in a job of its own on the area's commits once the plain part passes. With no `probe`, the GUI part runs for any change. |
| verdict | The command's exit status and vitest's `Test Files` counts: it passes only on exit 0 with no file failed, so a file whose setup or teardown throws fails even when every test in it passes. The counts are summed over every vitest run the command makes. A failing file that fails on the frozen commit too, with every test failing in it there as well, is set aside as `baseline`; a file of checks (weasel's `ci-checks.gate.ts`) is so set aside only for the checks the frozen commit fails. The verdict passes only when such files are all that failed and they account for the whole failure, so an unhandled error or a non-zero exit beyond the counted files still fails. The frozen-tree check runs `checks.verify.baseline.command` where the config gives one (the failing files alone, not the checks and builds after the tests; weasel's from 2026-12-19), and its answers are kept under `<state>/baselines/<tree>.json`, so no batch, run or round asks about the same file on the same tree twice. A failing file that `main` has changed since the tree the verify ran on and that the fix's commits do not touch is set aside with no check at all, its line reading `changed on main since …`: the landing tests it with `main` merged in. A scour fix run's batch stacked on an earlier one merges `main` into that tip first where `main` has moved past it and merges cleanly, so it is fixed and verified on what `main` holds now (Mike, 2026-12-19). |
| `env` | `{ NAME: value }`, exported before `command`, `repair.command`, `baseline.command`, `gui.command` and `gui.probe` alike, so the probe cannot decide on the GUI part under another environment than the verify runs in (fix 1693, 2026-12-24: weasel's verify set `CI=1` and its probe did not). |
| environmental | A failing run whose log has a line matching one of `checks.environmental`'s patterns (regex sources or RegExps, per line) ran on something other than the branch, so its failures are not the branch's: its verdict is `environmental` (and counts as unrun), `failed: environmental (<the line>); 28 failing tests not laid at the branch`, with no failing files or counts kept. No repair is paid for, a model job's verdict is run once more in a job of its own, and a guided `--land` refuses after a second one, naming the cause. The default matches alpo serving a library from the node's own checkout (`alpo: serving blits's source from ~/src/blits`), which failed weasel's fix 1693 twice on a node's stale checkouts of blits, weasel and windease (2026-12-24); a project sets its own list to replace it, or `[]` for none. |
| `fixup` | `{ command, message }` (`checks.fixup`): runs over the files a fixer's or repair's commits changed (`{files}`) before they are handed back, and what it changes is committed as one commit with `message`, so a finding a linter can fix is fixed rather than failed. |
| repair | A failing verdict goes, verbatim, to a repair job (`briefs/repair.md`, or the config's `briefs.repair`) on the area's commits, told to make it pass without weakening a test. Its commits are verified the same way. After two repairs that still fail, the area is left out of the batch, as a conflicting branch is. A run that timed out is not repaired: the area lands, and the capstone checks it. |
| capstone | A red gate's `fleet-fail:` files are laid at the area branches whose commits changed each file, else changed a file it reaches by relative imports, else changed a workspace package it imports, else, where exactly one branch changed a repository path its failure's message names (its `onto: fail` message and vitest `FAIL` block, as a test that scans the whole repository lists what it flags), at that branch; a file none of these reaches is unattributed. Each such branch gets one repair job given the gate's lines about its files, under the dollar cap (see "Limits"), which its verify step checks beside its own changes. A failed step (a check, not a test file) goes to the branches that changed a path the config's `gate.blame(logText, step)` reads from its output (weasel's reads the packages `check:unnameable` names, and for a failed `npm run lint -w <package>` the files biome
marks as errors, or the package where biome's diagnostic limit hides them); without one it is unattributed. Where the
failed step is a file of tests that run steps (weasel's `ci-checks.gate.ts`), `gate.blame` also gets each failing
test's name, which names the step; where `gate.blame` lays it at no branch, it goes, as a test file does, to the one
branch that changed a repository path its failure's message names (weasel's `check:part-caches` naming a new file,
2026-12-03). Repaired branches are patched again, the rest are left out, the batch is rebuilt, and the gate runs once more; not when every repair passed without a commit, none was left out, and `main` has not moved since the gate, as that would test the same tree again. A branch whose repair still failed is deleted once `main` fast-forwards, as an area its verify step left out has no branch, so a later round can pick its area again. A branch an earlier round left out that this batch retried gets no repair, its commits being that round's: it is left out again, as not repairable this round, and deleted once `main` fast-forwards, so no later batch retries it. Such a branch, and one whose repair the dollar cap or a stop request kept from starting, is deleted when a failure laid at it went away without it; only when every failure laid at it is one `main` already has, so the blame is unproven, is it kept in `left-out.json` for a later batch to retry. One cycle per round, and another after it only while its gate names fewer failures than the gate before the last cycle did; a later cycle's repair jobs are `repair-capstone-<N>`, and the report says how many cycles ran. |
| old failures | With a preflight, a red result's failures are first run on `main`'s tip (see "Preflight"), and the ones `main` fails too are no branch's to repair. Without one, a gate still red after the capstone lands anyway when every failure left is a test file that fails on the frozen commit too, checked as the verify step's baseline is, and a failed step is never discounted. Either way `main` has those failures already, so landing leaves it no worse, and the report says it landed over them. |

### A repair's verify

With `checks.verify.repair.command` set, a repair of a failing verify is not checked by running the whole verify again
(2026-12-22: weasel's repairs had cost 37 core-hours in 18, and 2 of 54 such runs failed). Its command runs in a job of
its own, outside the verify pool, with `{files}` as the files that failed plus those the repair's own commits changed,
and `$VERIFY_TESTS` as a pattern naming the tests that failed. What passed before the repair and is not reached by it
is the landing gate's to run again.

- **GUI part.** Its probe and command cover the commits the GUI part has not run on: the repair's alone where it ran
  before, and all the area's where a failing plain part had kept it from running. Files that failed there always rerun.
- **The whole verify runs instead** where the failing files do not account for the failure (an unhandled error, or a
  step the command reports with a line `skulkr: failed step: <name>`), and where the repair changed a commit it was given.
- **A failure under load.** Before each repair, the files that failed rerun alone on the area's commits, scoped as a
  repair's verify is but over no commits of its own. Where they pass, the full run's load failed them and not the
  commits: no repair is paid for, the area goes on, `verify.flaky` names the files, and the landing's gate runs them
  again (2026-12-22: renderer.patterns spent 75 minutes and two repairs on two timing flakes that each passed alone).
  Where they fail again, or pass and the GUI part the rerun then runs fails, the repair is given that verdict, so
  neither its brief nor its verify goes back to the full run's.
- **Conflict, capstone and reland repairs** always take the whole verify: they put a branch on code its own verify never
  ran on.

The night log prints a `verify` line per area and a `repair` line per repair; each area's `area.json` and the run's
`summary.json` keep `verify` (`ok`, `why`, `repairs`, `testFiles`, `failedFiles`), and the closing `night:` line counts
the areas that passed, passed after a repair, timed out, or were left out. The dashboard draws the repair as a lane
step after the fix.

weasel's config runs `npx vitest related --run` from the tree root over every project but `gate` and the browser
ones, with four workers, then ci.yml's checks (the `gate` project's `scripts/ci-checks.gate.ts`, whose tests are the
steps), and the browser projects with two workers on a GUI node. Its fixup runs biome from `packages/labkit` on
labkit's files, the one package biome lints, and `eslint --fix` on the other source files.

## Preflight

With `checks.preflight` set, the fleet gate runs only tests (2026-11-22): the checks run before it, and a red result
is checked on `main` before any branch is blamed for it, since a failure `main` already has is no audit branch's.

| Part | What happens |
|---|---|
| preflight | Before each gate joins the fleet queue, `command` runs on the batch's tip in a job of the round's `gate` lane, its `{tests}` the test files the last red result failed (none on the first pass); with `gui` (`{ command, project }`), the ones whose failure line's project `project` matches run instead in a GUI job beside it, at once. Its output marks failures with `gate.failPrefix` lines, so a red preflight reads as a red gate: its failures go to the capstone and the gate does not run. Passed, the gate gets `gateArgs` after its command (weasel's `--no-checks`, which skips the checks it would otherwise run). It passes as a verify does, on exit 0 with no test file counted failed, and a run with no failure line under a gate whose `failPrefix` is unset gives no verdict (`gateVerdictOf`, 2026-12-15). A preflight that gives no verdict (it never ran, timed out, or failed naming no failure) leaves the checks to the gate, and so does a gate after a capstone cycle whose every repair passed its verify, the checks included: the gate runs them beside its tests rather than a preflight running them again first (2026-12-06). |
| `main` | A red preflight or gate runs the preflight again on `main`'s tip, over the failing test files, its GUI part beside it. A failure line `main` prints too is `main`'s: the capstone gets the log without it, though a gate's first capstone cycle starts its repairs on the whole log while this check runs, and a repair whose every failure turns out to be `main`'s applies nothing and leaves nothing out (2026-12-06); and a red result with nothing else left lands over it (a preflight with nothing else left goes on to the gate). The round's report and night log say `main red at <sha>: N failures it has too`, naming each with the commit that last touched it (for a step, the paths `gate.blame` reads). A check on `main` that gives no verdict sets nothing aside. A failed gate step the preflight does not run (weasel's postbuild steps) runs after it on `main` where the preflight's `steps(where, logText)` gives a command for it, printing its own failure line if it fails there too; a step it gives none for is named in the night log as not checked, and stays the batch's (2026-12-05). |

weasel's preflight is `npx vitest run` over every project but the browser ones, on `scripts/ci-checks.gate.ts` and
`{tests}`, with its `scripts/vitest-fleet-fail.mjs` reporter, and its GUI part the browser projects over the browser tests. Its `steps` (weasel's `scripts/audit/steps.mjs`) reruns a failed `check:unnameable` over the packages the gate's log names, built first; other postbuild steps are found only by the gate.

## Early landings

A round's fixers finish over most of an hour, and its batch waits for the last of them, so a test failure in the
first area to finish surfaces only after the last. An early landing lands the ready part sooner: once per round,
while areas are still running, it patches the areas whose fixes came home and passed verify, batches them on `main`
as `batch/<date>-audit<N>-early`, runs the gate (its logs tagged `.early`) with a capstone cycle when red, and
fast-forwards `main` when green. The round goes on meanwhile; the run's status shows the landing's own step as `early`.

It starts when all of these hold, checked each minute (`src/early.mjs`, the config's `early`):

| Condition | Default |
|---|---|
| ready areas, of those the round picked | at least `share`, half |
| areas not yet finished | at least `left`, a quarter, so it never runs just before the round's own batch |
| the runner's free cores (`spare()`, onto's `onto top`) | at least `coresFree`, half |
| the fleet queue and this tenant's merge lock | nobody holds or waits for either |

What it differs in from the round's batch:

| | Early landing | The round's batch |
|---|---|---|
| record | none; the round's batch commits the whole round's, early areas' outcomes reading `landed early at <sha>` | committed on the batch |
| branches left out of earlier rounds | not retried | retried |
| a branch that will not merge | waits for the round's batch | left out, in `left-out.json` |
| still red after its capstone | its branches wait for the round's batch, and its batch branch goes | the batch and branches are kept |
| green, but `main` would not fast-forward | its branches wait for the round's batch, and its batch branch goes | the batch and branches are kept |

The round's batch merges the landed `main` in, as it does after any landing. `status.landed` carries `early: true`
until the round's batch lands, so `--resume` runs the round on rather than calling it landed, and skips the areas
already on `main`; their record then lacks `fixCommits`, which the early landing's status does not keep. `early:
null`, `--no-merge`, and a runner without `spare()` (the local one) turn it off.

## Carried findings

A fix job that never really ran (no node had room, a usage limit) leaves its area's findings unfixed, and the next
round's reviewers need not report them again. skulkr derives which findings are still open from the records, and
keeps no list of its own (`src/defectGraph.mjs` over `src/carry.mjs`'s reading of each record, read by
`src/carryRecords.mjs` from disk and unlanded batches).

| Term | Means |
|---|---|
| open | a round reported it, and no fixer of that area acted on it in that round or after |
| acted on | the fixer's report gives it a verdict line (fixed, not a defect, a question, …), matched by its words, or by its id when that fixer was handed it; a report with as many verdicts as findings handed over answers them all; or a fix commit's subject matches it |
| did no work | the fix job left no report holding a verdict or a `tally:` line, and no commits: every finding it was handed stays open |
| one defect | two rounds' findings of one area (counting those handed to it) citing a common file (or none) whose claims share enough words (`SAME_LIKENESS`); it keeps its first round's id, `r<round>-<n>` |
| its area | the area of the partition now holding most of the paths its `where` cites, so a recut hands it on with its code; one citing no path any area holds stays under the id of the area that found it. Handed to another area, its id is qualified by the area that found it, `<area>/r<round>-<n>`, since each area's ids restart at 1. Which area held it in an earlier round, for that round's dedupe and closes, comes from that round's file lists (the partition now only for a record without one) |

When a round's fixer is dispatched, its area's open findings that this round's reviewers did not report again are
carried in: `carried.md` beside the reports, each under its id and round, and the brief's source says so. The
fixer checks each still applies and leads its verdict with the id. The record keeps them as `carried.json`.

`--fix-only` (the service's `start` with `fixOnly: true` or a list of areas) runs a round of fixers alone, for
areas with open findings and not held by a live run or an unlanded branch, then verify, repair, batch, and capstone
as any round. It takes a round number and a record of its own; its `area.json` says `fixOnly`, and gives no pass to
an area's history. The map gives each area `openFindings`, a count, and `open`, the list, which the area panel
shows with each one's round.

## The defect registry

Every defect the project's rounds and landed saturation ledgers found, one JSON line each, in
`<record.dir>/defects/<area>.jsonl` under the area now holding its cited files. It is written from the record by the
rule above, never by hand: a round's record commit and each `scour land` write it again, and `skulkr registry`
writes it in the checkout, uncommitted. A line:

| Field | Holds |
|---|---|
| `id` | `d-` and 10 hex of a hash of its first sighting, so it never changes and parallel branches never collide |
| `area`, `claim`, `where`, `files`, `severity` | as its first sighting gave them; `files` the paths `where` cites |
| `status` | `open`, or what the fixer who last acted on it said: `fixed`, `dismissed` (not a defect), `duplicate`, `question`, `declined` (not fixed; a guided batch's `not fixed`, which says only that no commit named it, leaves it open), or `closed` when no verdict line matches; or a scour ruling's `dismissed` or `filed` (docs/scour.md "Close") |
| `resolved` | `{ round, area, verdict, sha }`: that fixer's round and area, and the commit its verdict names; `{ fix, area, verdict, sha }` for a scour fix run's, `{ ruling, date, why, in }` for a ruling's |
| `first` | `{ round, commit, date }`, or `{ ledger, commit }` for one only a ledger found |
| `sightings` | each round that reported it (the first with its area and reviewer), and each ledger defect that is it: `{ ledger: '<area>@<commit>', defect, occasions, sources }` |

A ledger is read ahead of the first round reviewed at or after its commit. A round finding like one of its defects,
in the same area, takes that defect over, and a later fixer's words close one; a defect only a ledger found is never
handed to a fixer, so open findings and carried findings are the same with or without ledgers (2026-11-25).

## Recurring causes

A fixer sees one area and one batch, so it cannot know its bug is the fiftieth of a kind. `skulkr causes` reads the
defects of every area together for the structure in the code that keeps making them, so it can be fixed once. The
mistakes behind the ones found by hand are in `docs/defect-patterns.md`.

| Command | Does |
|---|---|
| `skulkr causes` | Lists the causes that recur, most defects first, with how many are open and whether each is filed, fixed, or came back |
| `skulkr causes <cause>` | One cause, and every defect under it |
| `skulkr causes --read` | Has a model read the defects not read yet, 200 at a time, and put each under a known cause, a new one, or none. `--limit <n>` reads that many, `--again` also rereads those no cause fit, and `--dry` says how many and spends nothing |
| `skulkr causes --file` | Writes each recurring cause not filed yet to the project's to-do file as one structural fix with its defects, uncommitted; `--dry` prints them |
| `skulkr causes --done <cause> --in <sha>` | Records the structural fix. A defect under that cause found on code that already holds `<sha>` then reads as the cause coming back |

`causes` in the config: a cause recurs at `min` defects (10) over `areas` areas (2); `todo` is the to-do file
(`docs/TODO.md`); and `every` is how many unread defects make a landed scour fix run start a read by itself, logged to
`causes.log` in the state directory. It is 0, never, by default, since a read costs model money.

It reads on the agents table's `causes` row (Claude on opus, built in), with no tools, so it judges from each defect's
claim, cause, and scenario and never opens the code: check a cause before acting on it. Dismissed and duplicate defects
are left out. What it finds stays in the state directory (`causes.json`), and no reviewer is told of it, so the estimates
of what is left are not skewed.

## The index

`<record.dir>/cache/skulkr.db`, a SQLite database (`node:sqlite`) built from the committed record and ignored by git
(`.skulkr/.gitignore`). It is built again whenever the record's tree at `HEAD`, or any change to it not yet committed,
differs from what it was built from, so it is never edited and never out of date. `skulkr q <sql> [--json]` queries
it; `scour ls` reads each landed ledger's defects' registry lines from it. `map` reads the record itself.

| Table | A row per |
|---|---|
| `areas`, `files` | area of the partition, and each of its files |
| `defects`, `defect_files` | registry line (`status`, `verdict`, `resolved_round`, `resolved_fix`, `resolved_ruling`, `resolved_sha`, `resolved_date` (a ruling's), `first_round`, `first_ledger`, …), and each path it cites |
| `sightings` | report of a defect: a round's (`round`, `area`, `reviewer`) or a ledger's (`ledger`, `ledger_defect`, `occasions`, `sources`) |
| `passes` | round's area record: its counts, Chapman's estimate, `cost_usd`, `commit`, `date` |
| `jobs` | job in a round's `usage.jsonl` |
| `ledgers`, `occasions` | landed saturation ledger, and each of its occasions |

    skulkr q "select area, count(*) open from defects where status = 'open' group by area order by open desc"

## A sweep

A config's `sweep` is an extra check run once per round beside the reviews, whose findings go to one fixer. It is
an object:

| Field | Is |
|---|---|
| `id`, `title` | its name in branches, the record, and the log |
| `run(ctx, dir)` | runs the check and answers `{ ran: true, exit, summary, dead }` or `{ ran: false, why }`; `ctx.runFree(job, logPath)` runs a runner job from the frozen tree; `dir` is its directory under the night's |
| `findings(dead)` | the found items as a reviewer-format findings file |
| `source(commit, reportPath)` | what the fixer is told its findings are |
| `section(result, outcome)`, `line(result)` | the round README's section and the log's line |
| `recordFiles` | `[from, to]` pairs copied from its directory into the record, beside `findings.md` and `fix.md` |

weasel's control sweep, its `scripts/audit/sweep.mjs`, is the example.

## Runners

A runner launches jobs on nodes. A config's `runner` picks one:

| `runner` | Jobs run |
|---|---|
| `'local'` (default) | On this machine, as node `local`. Each job gets a clone of the project from a pool in `<state>/trees/`, sharing the project's objects (`git clone --shared`), reset to the job's commit and cleaned before it runs, so one job never sees another's leftovers; `node_modules` is kept, so a fixer installs only when the lockfile changed. The pool holds one clone per job running at once, at most `reviewSlots + fixSlots` across a run. A job past its timeout is sent SIGTERM with its children, and SIGKILL 30 seconds later if any are left. A run that exits or is sent SIGTERM, SIGINT or SIGHUP takes its running jobs with it; a job outliving its run (one killed with SIGKILL) keeps its clone leased until it ends. |
| `'onto'` | On an onto fleet, one `onto do` per job with no node named: each waits in onto's queue and starts on whichever node has room first, so a busy or missing machine never holds a job. skulkr bounds only how many run at once (`concurrency`); what each node takes is its own onto policy (`onto set <node> --refuse kind:fix`, `--quiet`, `--weight`). `--nodes` still pins a run's jobs. Every node that takes reviews or fixes runs `claude -p` itself, so it needs the CLI logged in (and `claude.configDir`, if set, present there); a node that isn't should refuse those kinds. |
| a module path | Whatever its `createRunner(cfg)` answers. |
| an object | That object. |

The interface, documented in `src/runner/onto.mjs`: `run(job, { cwd, log })` answering `{ status, busy, refused,
noRoom }`, `unavailableNodes()`, `jobs(sinceIso)` (what the dashboard's lanes are drawn from), and optionally
`progress()`, each running job's own count by task (a running step's fill). `src/runner/local.mjs` is the smallest
complete one.

A landing's jobs (its preflight, gate, frozen-tree checks and capstone and conflict repairs) carry `ONTO_PRIORITY=1`
in their environment (`landingEnv`, `src/runner/index.mjs`), so every fleet call they make waits ahead of fixes' in
onto's queue: a landing holds the merge lock, and every run waiting to land waits on it (2026-11-30). An onto without
`--priority` ignores it.

### Jams

`skulkr jams` (exit 1 on any) reads the locks a landing waits on, the merge lock, the tenant's fleet gate and a
landing train's leader, from their files under the state directory, and names each cycle of processes waiting on one
another: a deadlock, which no wait ends, and so needs one of them ended. It also names a lock held past
`saturate.jamHoldMin` minutes (120), and a stalled queue: one with items above its cut, not paused, and no drain live,
which nothing will take until a drain starts (2026-12-14). The service logs each jam as it appears and clears, its status carries them so
the menu bar lists them among its problems, and `scour drive ls` prints them under its runs (2026-12-08, after
weasel's 398 and 412 sat deadlocked on the merge lock and the fleet gate).

### Lines of code

`skulkr loc [--by area|partition|language|file] [--prefix <area>] [--ref <commit>] [--json]` counts the project's
source at `main` (or `--ref`) by scour area, round area, language or file, split into blank, comment and code lines
(`src/loc.mjs`, ported from schema-engine's `tools/loc.py`, 2026-12-15). A comment-only line is comment, a line of
code with a trailing comment is code (`trail` counts them), and a Python docstring is comment. It reports and writes
nothing. Every other line count in skulkr, the partition's `maxLines` and scour's per-thousand-lines figures among
them, still counts every line, blank and comment ones included.

### Watching a run

While jobs run, the run prints a heartbeat line for each, every 2 minutes when it has moved and every 10 when it has not
(`src/heartbeat.mjs`). The run's log and `night.log` get the same lines, which nothing parses:

```
job forge.vite.part1-fix on local · 21 min · commits 10/10 · checks 6/7, 2 failing · tests 84, 3 failing · now: running: npx vitest run packages/…
```

The counts come from the job's progress filter (`src/progress.mjs`). A fixer's filter, which repairs run through too
(2026-12-05), also writes `skulkr:` lines to its log, which onto ignores: each command it starts, each commit with its subject, and each check with the tests it
failed. The local runner keeps each counter apart (commits, checks, tests) and takes the latest `skulkr:` line as the job's
`now`, so the dashboard's fix column counts only commits, its checks column counts checks, and both tooltips show `now`.
The onto runner reports only its first counter, so its lines carry commits alone. A job that a resume starts over
gets `skulkr: relaunched at <time>` in its log, below the earlier run's lines. A fixer's log also carries what it says
between tool calls (`skulkr: says: …`), and a job that hands a verify to the fleet writes `skulkr: on the fleet as
<task>` once onto has it. A Claude reviewer's log gets `skulkr: finding {"claim","where"}` for each finding as its
findings file gains it, on either runner, since the fleet streams a job's output back as it runs (2026-11-25).

Resting the pointer on a running round's lane opens the end of that area's newest job log beside it, read from the
round's `jobs/<area>/` every 3 seconds while it shows, and where that log hands its job to the fleet, the fleet task's
own last lines from `onto logs --tail`.

### Local fixers

With `--local-fix` (or `localFix.enabled` in the config), fixers and repairs run on this machine and every other job
stays with the runner. `scour fix` takes the flag and the setting too, `--queue` included. Their `claude -p` runs as the
account the agents table sets ("The account", under "Agents"), else the one that started the run: its `CLAUDE_CONFIG_DIR`, else
`claude.configDir`, else the CLI's default account. They keep `claude.settingSources`, so the account changes and
the rules a fixer reads do not.

| | Under `--local-fix` |
|---|---|
| Where | The local runner's clones in `<state>/trees/`, as node `local` |
| How many at once | `localFix.slots` (2), apart from the fleet's fix slots; `<state>/limits.json`'s `localFix` changes it for runs already going |
| A fixer's verify | Not in its job: skulkr runs it on the runner in a verify job of its own, as it does a GUI verify |
| On the dashboard | The onto runner lists the local runner's jobs and progress beside its own, so a local fixer's lane fills like any other |

A fixer runs its brief's own checks where it runs, so each local fixer runs tests and lints on this machine. Each clone
also keeps its own `node_modules`. The flag needs the onto or the local runner; under the local runner, where every
job is local already, it changes only the account. A resumed round takes the flag again from its own command line.

### Local mode

With `--local` (or `local.enabled`), the run's only traffic off this machine is its model calls, made by Claude Code as
the account that started the run. Every job (reviews, matches, fixes, repairs) and every check runs here.

| | Under `--local` |
|---|---|
| Runner | `local`, whatever the config names; its nodes and concurrency go back to the local runner's defaults |
| Agent | `claude` for every role; a config naming another agent is refused before anything runs |
| Account | the agents table's ("Agents"), else the `CLAUDE_CONFIG_DIR` the run was started under, else `claude.configDir`, else the CLI's default account |
| `main` | fast-forwarded locally, never pushed (`git.push` is off) |
| Model jobs | refused `WebFetch` and `WebSearch`, beside each role's own refusals |
| Agents | under the local runner, at most `local.agents` model jobs (default 6) at once, whatever their role, each also holding its role's slot; `"agents"` in `limits.json` changes it for runs already going. A verify job runs no model and holds none (2026-11-24) |
| Verify | under the local runner, each verify (a fixer's hand-back, a verify or GUI verify job, a baseline) and the preflight runs on the onto fleet with `onto do --kind test`, under the project's `origin` URL, added to the job's tree as its `fleet` remote, so unpushed commits reach the node. It runs here where `onto` is missing or `origin` is no URL; where onto fails before the job starts, it asks three times a minute apart, then fails with 75 rather than run here (2026-11-26). `local.fleetChecks: false` keeps every verify here. A fixer gets the same path as `{{onFleet}}` in its brief, put before a whole-repo check (weasel's `checks:gate`): `.skulkr/in/on-fleet <kind> <minutes> <name> -- <command>` (2026-11-24). A fixer, repair or conflict repair gets `{{onFleetTests}}` before its test command the same way, and runs every test file it names in that one call, never one call per file (2026-12-05). Each command in `local.fleetOnly` is refused to a fixer run bare, so it takes that path (2026-11-25) |
| The run's environment | `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1` (no telemetry, error reports, or updates) and `npm_config_offline=true` (`npm ci` and `npx` use only npm's cache, and fail rather than download), inherited by every job and command the run starts |

skulkr cannot see what a project's own commands do. A gate or preflight that sends work to a fleet still does, so
`local.override` names the settings local mode replaces: each top-level key it holds replaces the config's whole,
`gate` included, so no fleet-only field is left behind. weasel's example sets none: its gate stays on the fleet,
since only model calls need to stay local.

The dry plan and the night log open with a `local:` line naming the account. Like `--local-fix`, a resumed round takes
the flag again from its own command line.

## Agents

An agent (a harness) runs a model job. Which harness runs each stage of the pipeline, on which model and effort, is
one table for every project on this machine, the agents table (Mike, 2026-12-21: "everything should draw from that one
prefs table"; `src/agentTable.mjs`): `~/.config/skulkr/agents.json`, or the file `SKULKR_AGENTS` names. Each harness's
other settings are the config block named for it (`claude`, `codex`). The interface every agent answers is documented
in `src/agent/index.mjs`.

    {
      "fix": { "harness": "codex", "model": "gpt-6.2-sol", "effort": "high" },
      "delve": { "sources": [{ "harness": "codex", "model": "gpt-6.2-sol", "effort": null }, { "harness": "claude", "model": "opus", "effort": "medium" }] }
    }

A stage the file leaves out, or holds a bad row for, runs on its built-in row, what every tenant ran on 2026-12-21, so
a machine with no file runs as they did. A row holds its harness and the fields set in it; a model or effort it leaves
out follows the table behind it, here the built-in one: that stage's row where it is on the same harness, else the first
row in pipeline order that is, delve's sources first, else the harness's own default, which a null always means. Delve's row is its list of sources, each one blind review a pass, no harness twice: a ledger records each
pass's source by its harness. The table is read again at every use once the file changes, so a drain or the service
already going takes a change at its next job. A scan runs on LM Studio (the `lmstudio` block) and is not in the table.

| Stage | Kind | Built-in harness, model, effort | Budget and cache chain |
|---|---|---|---|
| `delve` | review | sources `[codex]`, `gpt-6.2-sol` | delve, review |
| `review` | review | claude, opus, medium | review |
| `match` | answer | claude, haiku | match |
| `fold` | answer | claude, opus | fold, ledgerMatch, match |
| `triage` | read | claude, opus, medium | triage, fix |
| `fix` | edit | claude, opus, medium | fix |
| `repair` | edit | claude, opus, medium | repair, fix |
| `conflict` | edit | claude, opus, medium | conflict, repair, fix |
| `causes` | answer | claude, opus | causes, fold, ledgerMatch, match |
| `categorize` | answer | claude, haiku | categorize, match |
| `scanVerify` | review | claude, opus, medium | scanVerify, review |
| `scanProve` | edit | claude, opus, medium | scanProve, fix |
| `scan` | scan | lmstudio, the only harness it takes | — |

A review stage reads the tree and may run `git log`, `show`, `diff` and `blame`; a read stage reads and writes nothing;
an answer stage has no tools; an edit stage edits and commits in its job's tree. A stage's `budget` and Claude's
`cacheTtl` are still the config's, read along the stage's chain. Jobs start without the account's own settings, so
opus at medium effort is named; the ledger matcher stays on opus: replaying 15 past matches, haiku and sonnet each got
one wrong where opus agreed on all (`scripts/matcherTrial.mjs`, 2026-11-26).

`skulkr agents` lists the table, a `*` on each stage the file leaves built in; `skulkr agents set <stage> [--harness H]
[--model M|none|inherit] [--effort E|none|inherit]` sets a stage's row, `inherit` handing a field back to the table behind (a changed harness takes the first row in pipeline order with
that harness, delve's sources first, unless its model is named), `set delve --harness H …` one source's model and
effort, and `skulkr agents sources <harness…>` delve's sources, in order, each keeping its own settings. Each refuses an
unknown stage or harness, scan, and a harness the stage cannot run (Codex needs a model `codex.prices` prices); `--json`
prints the table for the dashboard, whose **Agents** prefs tab shows a row per stage in pipeline order and sets it
through the same command. A harness no agent answers to, or one that cannot run its stage, also fails a run's plan
before anything is spent; local mode refuses a table naming any harness but Claude for a stage it runs.

`--sources a,b` (on `scour delve`, `run` and the cuts) and `--matcher <harness>` (on `delve`, `run`, `fold` and
`ingest`) override the table for that one command, each harness on its first row in the table; nothing stores them.
The config's `agent`, `agents`, `saturate.matcher`, `saturate.sources`, `claude.models`, `claude.effort`,
`codex.models`, and `codex.effort`, which held these choices before, are refused with a message naming the table, as is
the same key under `local.override`.

**A repository's own rows** (2026-12-22) go ahead of the machine's table and behind a command's own: `agents.json` in
its state directory, in the table's shape, holding only the stages it overrides. An override is a stage's harness, or
delve's list of sources, with whichever models and efforts are set beside it; the rest of the row follows the machine's,
its later changes too (Mike, 2026-12-24), as every other stage does. Setting a model or effort keeps the row's harness with
it, since a model belongs to one; handing the last of them back clears the row, unless its harness is not the machine's. A
bad row is passed over. `--tenant <name>` on `skulkr agents`, `set`, and
`sources` lists and sets that repository's rows, each marked and shown beside the machine's, and refuses what that
repository's config cannot run; without it they are the machine's, even run from inside a repository. `skulkr agents
unset <stage…>` clears rows, a repository's back to the machine's, the machine's back to built in. The Agents prefs tab
opens on **All repos**, naming the repositories that differ on a stage; its switch shows one repository, inherited rows
dashed, its own with an accent edge, the machine's row, and an undo. Editing an inherited cell overrides it. Every harness,
model, and effort offers **Project default** there, and **Built in** under **All repos**, naming what the cell would run; a cell
that follows shows its value in gray, and picking it for the harness clears the row. **Reset
all** clears the machine's table alone.

**The account** (Mike, 2026-12-24). Either file may also hold `account`, the Claude config directory that jobs on this
machine run under. `skulkr agents account <account>` sets it, by label (`PW`) or directory, from the accounts signed in here
(each `~/.claude` or `~/.claude-<name>` whose Claude Code state names one), `--tenant` for one repository, and `skulkr agents
unset account` clears it; the Agents prefs tab has it above the stages, one for every stage. First comes a command's
`--account`, then the repository's, then the machine's. Where neither file sets one, a queue's drain and the jobs it starts run
as the dashboard does (Mike, 2026-12-24), and any other run keeps the account it was started under. The dashboard's server
records its account as it starts listening on its own port, 5214, in `~/.local/state/skulkr/dashboard.json`
(`SKULKR_DASHBOARD_ACCOUNT`), which stands until the next start: restarting it on another account moves every drain. The
account is read as each job
starts, so a drain or run already going takes a change at its next job, a job running keeps its account to the end, and one
held near a limit or parked by one goes on once it is moved to an account that may run. A live run's badge follows each
job it starts. A fleet job uses its node's sign-in, and a session's guided fix or `scour next` its own account, whatever is set.

| Harness | Runs |
|---|---|
| `claude` | `claude -p` with the table's model and effort and the `claude` block's tools and cache lifetime, each job stopped at its role's `budget` in dollars; reply and usage come from the job's `claude.json`. |
| `codex` | Reviewers, matchers and fixers (2026-12-04): `codex exec --json` in the `workspace-write` sandbox (a job's tree is thrown away, and only `.skulkr/out` comes home), without the node's `config.toml` unless `codex.ignoreUserConfig` is false, on the table's model for the stage, which it must name. The sandbox keeps `.git` read-only, so a fixer's job adds the tree's git common directory (`--add-dir`) to commit. A fixer's progress counts its commits by their `Defect:` trailers as Claude's does (`src/codexProgress.mjs`, which imports `src/progress.mjs`), but reads no check tallies and writes no checks proof, so its hand-back's verify runs every check. Codex reports tokens but no cost and takes no budget, so a job is priced from `codex.prices[model]` (`{ input, cachedInput, output }`, dollars per million tokens; skulkr prices `gpt-6.2-sol`, and a table naming another model needs the config to price it) and bounded only by `codex.timeoutMin`. Its reviewers get `briefs/codex/reviewer.md`, which reads files with shell commands and takes `AGENTS.md` as already loaded, unless `codex.briefs.reviewer` names another; its other roles take the config's briefs, whose `{{instructions}}` and `{{coAuthor}}` it fills as `AGENTS.md` and `Codex <noreply@openai.com>` (Claude's: `CLAUDE.md`, `Claude Opus 5.5 <noreply@anthropic.com>`). Claude's `fixDenied` has no Codex counterpart, so a Codex fixer is not refused `local.fleetOnly`'s commands. Every node it runs on needs the Codex CLI logged in. |

Every Claude job runs under a kill guard: a hook on its Bash calls (`src/agent/noPatternKill.mjs`, passed in `--settings`)
refuses `pkill`, `killall`, and a `kill` fed by `pgrep`, `ps`, or `lsof`, and a line in its system prompt says why.
`claude.settingSources` keeps the user's own hooks and instructions out of a job, so a guard kept there never reaches one:
on 2026-12-22 a fixer's `pkill -f "vitest run" -u $(id -u) -n` killed processes all over the machine, since macOS's `pkill`
takes `-u`, the user id, and `-n` after a pattern as more patterns. The hook refuses the call if it cannot run. A Codex job
needs none: its sandbox refuses signals to processes outside it.

Running one reviewer of each pair on each harness is not built yet.

### Quota

A Claude account on plan usage can run past its 5-hour or weekly limit into overage, which is billed. skulkr holds an
account's work before that (Mike, 2026-12-23: "i mainly want to prevent metered usage"), with no service or dashboard
running: each job, delve, fix run, and drain asks for itself (`src/quotaGate.mjs`).

| On an account | What skulkr does |
|---|---|
| 5-hour limit at 80% or more | Holds its work, which goes on by itself once that window resets |
| Weekly limit at 80% or more | Holds it until `skulkr quota resume`, even past the reset |
| In overage | Stops its running jobs, dropping what each had done, and holds until `skulkr quota resume` |
| No reading in the last 15 minutes | Starts one job; the rest wait for the reading it brings |

    $ skulkr quota
    MSB  5h –                            week 39%
    PW   5h 82%  held, resumes 11:30pm   week 14%
    GPT  5h –                            week 24%

- `skulkr quota resume <account>` clears a weekly hold until that window resets, and an overage hold for one job, whose
  reading decides the rest: until that job reports, an older reading or the status line's does not count as recent.
- `skulkr quota limit <account> [--5h N] [--week N]` sets the percentages it is held at. `--json` prints the listing.
- `skulkr quota holds <account> off` never holds that account, on any node, nor stops its jobs in overage, until `holds <account> on`;
  `skulkr quota` lists it as `never held`. For an account that cannot bill (MSB: Mike, 2026-12-24).
- The dashboard's top bar shows each account's percentages on every page, `PW [31% | 4%]`, 5-hour then weekly, a held one
  marked; clicking one opens them all with their resets and a **Resume** button. A live run's card names the limit it waits on.
- A held run waits in place, keeping its lease, worktree, and place, and its log says why and until when. A halt, a
  stop, or a round's deadline ends the wait, but holds back no job while nothing holds the account. Jobs already
  running when a limit nears 80% finish.
- A landing never keeps the merge lock while it waits on a held account: its capstone repairs lend the lock to any
  landing that comes to wait, and a conflict repair it needs under the lock is refused, that branch left out.
- An account is a config directory on a node, so work on another account goes on, and setting another in the Agents prefs tab
  ("Agents", "The account") moves held work to it. A fleet job spends its node's
  sign-in (`PW @studio`); before the runner picks a node, a hold or a recent reading on any node under that directory counts.
- `--metered` turns holds off for its run, with `--fleet` too. Codex is never held.
- `GPT` is the ChatGPT account Codex is signed in to on this machine, shown and never held (Mike, 2026-12-25). Listing the
  accounts asks Codex's app server for it, at most every 2 minutes, which runs no model (`src/codexQuota.mjs`). It reads
  `unknown` where the agents table uses Codex and Codex has not answered.

Readings come from each job's own stream (`rate_limit_event`), taken out of its kept log, and from the status line's
`rate-limits.json` in the account's config directory, the newer counting for each window. A field either leaves out is
unknown, never zero. Where a job brings no reading, others go on without one for 15 minutes, and a finished job that
looks metered by its cache writes ("Local mode") still holds the account, unless the config sets its stage's
`claude.cacheTtl`, as it does a fix's.

Readings and holds are kept in `~/.local/state/skulkr/quota/`, a directory per account, and thresholds in
`~/.config/skulkr/quota.json`, by label. `SKULKR_QUOTA=<dir>` moves all of it there, thresholds to `<dir>/limits.json`,
and `SKULKR_QUOTA=off` turns quota off, stopping no job in overage.

## Scour

A round's two reviews estimate what an area holds from one overlap. `skulkr scour` (aliases `saturate`, `sat`) asks the
question harder for one area: blind reviews of it, again and again, each delve's at `main`'s tip (docs/scour.md "Following `main`"),
until capture–recapture says further reviews would find little new; then it fixes what they found. Nothing it records
feeds a round's history, calibration or queue; its landed defects and their fixes reach the registry ("The defect
registry"). `docs/scour.md` holds the fix stage's design and detail.

### How it works

    delve ──► fold ──► stop rule ─┬─ goes on ──► delve
                                  ├─ holds ────► fix queue ──► fix run ──► landing ──► registry
                                  └─ one defect seen stopSeen times ──► spot fix ──► delve
                                         fix run's questions, design-sized defects ──► ruling ──► fix plan / registry

| Stage | What happens | Kept in |
|---|---|---|
| delve | One blind review of the area per source in `--sources` (else the agents table's delve sources, `codex` built in), at `main`'s tip, where the delve moves the ledger first | `<state>/scour/<area>/reviews/` |
| fold | The **ledger matcher** says which of a review's findings are defects the ledger holds and which are new | the ledger's `occasions` and `defects` |
| stop rule | After each pass: the estimates and the next defect's price against their limits, `--max`, `--usd` | the stop reason on `ls`, the report |
| spot fix | A delve that has found one defect `saturate.stopSeen` times (5) pauses, even before `minPasses`, and that defect alone is fixed, by a fix run or by hand; the area can then delve again | the ledger's `spotFixes` |
| fix queue | Areas waiting for a fix run, ordered; a stopped delve does not queue its area, `fix add` or `bump --fix` does | `<state>/scour/fix-queue.json` |
| fix run | Triage batches the area's open defects; each batch goes to a round's fixer job, verified and repaired as a round's is, on a branch `scour<N>-<area>-b<k>`; the run lands the area's newest branch through the rounds' batch, gate and merge | `<state>/scour/fix-<N>/record.json` |
| ruling | A person's or a session's answer to a fix run's `question` verdict or a design-sized defect: `fix`, `dismiss`, `filed` or `fixed` | `<record.dir>/scour/rulings.jsonl`, committed |
| landing | The ledger, and a fix run's record, committed to `main`; the registry rewritten from them, closing defects by fix verdicts and rulings | `<record.dir>/scour/<area>/<commit>/`, `<record.dir>/defects/` |

### Using it

    skulkr scour run <areas…> [--usd <n>]      # delve each area to its stop rule (or one: skulkr scour delve <area>)
    skulkr scour delve run <area>…             # delve these areas: they go above the delve queue's cut, and a drain starts
    skulkr scour delve new --lanes 4           # delve every area with no ledger yet, four at a time
    skulkr scour ls                            # every ledger: estimates, cost, defects, stop reason
    skulkr scour fix add <area>…               # queue stopped areas for fixing
    skulkr scour fix run <area>…               # run these areas: they go above the fix queue's cut, and a drain starts
    skulkr scour fix ls                        # the fix queue, with its cut
    skulkr scour lanes --fix-runs 2            # how many delves and fix runs the drains keep going, and whether they refill
    skulkr scour rule <area>                   # what awaits a ruling; then rule it:
    skulkr scour rule <area> D7 dismiss --why "…"
    skulkr scour rule <area> D7 D9 fix --why "…"  # one cause: one fix, F7, for both
    skulkr scour symptoms                      # queued defects not yet read for a cause above the one recorded
    skulkr scour symptoms <area> D7 --read     # read, and not a symptom
    skulkr scour triage ls                     # areas the triage stage would rule and read (docs/scour.md "Triage")
    skulkr scour triage run <area>…            # triage them unattended, one model job per area (an area awaiting
                                               # a ruling triages without this, as a fix run or delve ends)
    skulkr scour land --all                    # commit every ledger to main

`skulkr scour --help` prints the whole command line. A queue's commands also read verb first (`scour run delve a`), and
the spellings before 2026-12-14 (`scour cut`, `scour queue …`, `scour split cut`, `run --cut`, `fix --queue`, `split
--queue`) still work, printing the new one.

| Command | Does |
|---|---|
| `next` | Session mode's bookkeeping: prints the next task for a subagent (below) |
| `delve` | Delves one area until its stop rule holds; `delve` may be left out |
| `run` | Delves several areas within one budget ("Choosing the next pass") |
| `delve run [areas…]`, `fix run`, `split run` | Sets the areas above that queue's cut, the ones its drain takes, and starts the drain if none is live; no areas puts the cut back at the top. `delve run --sources` sets the sources they review with (docs/scour.md "Queues") |
| `delve new` | Puts every area with no ledger yet above the delve queue's cut, after those there, and starts the drain if none is live; `--lanes N` sets the delve lanes first, `--sources` the sources those it adds review with, and `--dry` only lists them (docs/scour.md "Delve queue cut") |
| `delve ls`, `fix ls`, `split ls` | Prints that queue with its cut; `fix ls` lists live runs first |
| `fix add`, `fix drop` | Adds areas to the fix queue, or takes them off it; the delve and split queues hold every area that qualifies, so they have neither |
| `delve drain`, `fix drain`, `split drain` | The drain `run` starts: whenever fewer jobs than its lanes say are live, starts the next area above the cut as a detached process logging to `<state>/scour/<kind>-<area>.log`; ends once nothing above the cut waits and its jobs have ended. `fix drain --lanes N` sets the fix lanes first |
| `split` | Cuts delved parents into the subareas `saturate.subareas.arms` gives them (docs/scour.md "Subareas") |
| `carry [areas…]` | Moves the defects, open and closed, of each ledger whose files another area holds now to that area, retiring a ledger whose area is gone or empty; `carry --closed` brings over what earlier splits and carries left behind (docs/scour.md "Carry") |
| `areas` | Lists scour's areas, subareas included, or the files of those named ("Ledgers") |
| `fold` | Folds reports left unfolded, as after a matcher failure; `--matcher` here and on `delve`, `run` and `ingest` overrides the agents table's `fold` |
| `ingest`, `import` | Bring in a report, or a whole experiment, made elsewhere ("Ledgers") |
| `fix` | A fix run over the area's open defects; `--dry` prints the plan, `--batch` runs only those batches, `--defects` sends exactly those defects as one batch, at most 32 (with `--size`, plans them at that size), `--size` caps a batch (1 to 32), `--on` sets the base, `--ready` leaves the branch for the repository's own batching, `--spot` fixes one defect as a spot fix, `--local-fix` runs its fixers here ("Local fixers") |
| `fix … --land` | Lands an area's newest fix branch with no fixing, for a run whose landing crashed, stopped or went red; several areas start at once and ride one landing train |
| `guide` | A guided fix run: a fix run whose fixer is the Claude Code or Codex session running it, landed through the gate with `--land`; `--take` turns the area's live fix run into one (docs/scour.md "Guided fix runs", "Taking over a fix run") |
| `bump` | Puts areas at the head of the delve queue, or the fix queue with `--fix` (queuing them); `--clear` takes the bump back |
| `lanes` | Prints the drains' lanes, or sets those its flags name: `--delves` and `--fix-runs`, how many delves and fix runs the drains keep going (at least one; `saturate.delves`, 2, and `saturate.fixLanes`, 1), and `--delve-refill`/`--fix-refill off`, a drain that starts no more as its runs end (the sources a queued delve reviews with are the agents table's, "Agents"). Kept in `<state>/limits.json` and read again at every check, so a live drain follows; the dashboard's Runs prefs set them too (docs/scour.md "Lanes") |
| `halt` | Cancels an area's live delve after its current pass, or its fix run after its current batch, and drops a guided fix run (docs/scour.md "Canceling"); `--clear` takes it back |
| `flag` | Sends defects whose fix run verdict is in doubt back to a fixer, kept in `<state>/scour/flags.json` |
| `rule` | Lists what on the area awaits a ruling, or records one ("Rulings") |
| `batches` | Every fix run's batches, then cost, minutes and share fixed per defect at each batch size |
| `arms` | The subarea experiment's read and prior (docs/scour.md "Subareas") |
| `scan` | Has a model on LM Studio read an area and list possible bugs, scored against a landed ledger with `--score` and checked by Claude with `--verify`; never writes a ledger (docs/scour.md "Scan") |
| `land`, `ls`, `report`, `rm` | Commit ledgers to `main`, list them, rewrite one's report, delete one |
| `name` | Shows an area by a name in place of its id, resolved back wherever an area is asked for; lists names with no area (docs/scour.md "Names") |

### Delving

Each **occasion** is one report. Claude's occasions come one of three ways:

| | Local mode (the default) | Session mode | Fleet mode (`--fleet`) |
|---|---|---|---|
| Who reviews | `claude -p` jobs, as a round's reviewers | Subagents of a Claude Code session | `claude -p` jobs, as a round's reviewers |
| Driven by | `skulkr scour delve` or `scour run` | The `skulkr-scour` skill, calling `skulkr scour next` | `skulkr scour delve` or `scour run` |
| Runs on | This machine, as `--account`, the agents table's account, for a drain the dashboard's, or the one that started the run | This machine, as the session's account | The configured runner, as each node's signed-in account |
| Measured cost of a review (Opus, 2026-11-26) | $1.21–1.57 | $1.72 with files preloaded, $2.48–4.37 before | as local |

**Local mode.** `delve` and `run` without `--fleet` run every job on this machine, each `claude -p` as `--account <config
dir>` where given, else as the agents table's account ("Agents"), else, from a queue's drain, as the dashboard's, else as the one that started the run (its `CLAUDE_CONFIG_DIR`, else Claude Code's default),
never the config's own `claude.configDir`: weasel's names the account its fleet nodes run as, which a local run must not spend
(2026-11-26). Reviews and matches run on Claude Code's own cache
lifetime rather than `claude.cacheTtl`'s, an hour on plan usage, so each job's cache writes show which it ran on: a
job that wrote only the five-minute tier ran in usage overage, which is metered, and the account is held after that
iteration ("Quota"), the delve and `run` waiting in place, unless `--metered` approves metered usage for the run.

**Session mode.** `skulkr scour next <area>` keeps the books between subagents. It freezes the area's worktree and
holds its ledger for the session (its lease names the session's Claude Code process, `$CLAUDE_PID`, so it lasts
until the area stops or the session dies), then prints the next task: a review, or a ledger match, with the model to
run it on and a prompt file. The prompt is the round reviewer's brief (or the ledger matcher's) under
`briefs/scourSubagent.md`, which points the subagent at the frozen tree and has it answer in its final reply: Claude
Code refuses a subagent's write of a report file (2026-11-26). A review's files are preloaded: their contents are
written to part files beside the prompt, which the subagent reads whole in its first turn, since each later turn
rereads everything before it (2026-11-26). Once that subagent is done, `skulkr scour next <area> --agent <id>` reads that reply and prices it from its transcript (`<config dir>/projects/<project>/<session>/subagents/agent-<id>.jsonl`, each
message's usage at `claude.prices`), folds what it can, and prints the next task, or `stop <area>: <reason>` once the
stop rule holds, when it removes the worktree and lets the ledger go. It stops at `stopSeen` like a delve, but starts
no spot fix. `next` without `--agent` while a task is out
prints that task again, which is how a restarted session picks up; `--release` lets go of the area instead, dropping a task still out (a review already taken in stays unfolded), so a local or fleet `delve` can take it. A match whose reply does not check out is handed
out once more, then left unfolded for `scour fold`. The per-job dollar ceilings in `budget` do not apply to subagents.

**Never metered unasked.** `next` hands out a task only while the session is on its plan's usage, which it reads from the
session's own transcript: a session on plan usage writes the prompt cache's hour tier, and one in usage overage drops to
five minutes (an inference from observed sessions, 2026-11-26; Claude Code reports nothing more direct). Any
other answer, a five-minute write or a transcript it cannot find, prints `pause <area>: <why>` and starts nothing; the
task waits recorded, and the next call once the session is back on plan usage hands it out. It prints the same while
the session's account is held near a limit ("Quota", 2026-12-24). `--metered` starts passes regardless, for a run
approved to spend metered usage (2026-11-26).

**Fleet mode.** `skulkr scour delve <area> --fleet` (or `skulkr scour <area> --fleet`) sends its jobs through the
configured runner, so each spends the account signed in on the node that takes it. In local and fleet mode alike, a
delve freezes a detached worktree of the ledger's commit (`.worktrees/<prefix>-saturate-<area>`, removed when it ends)
and runs one review per source in `--sources` at once, each exactly the job a round's reviewer runs on that agent
(`claude` or `codex`, see "Agents"): the same brief, its files preloaded where `review.preload` and the agent allow.
Each finished report is kept beside the ledger
as `reviews/unfolded-<NN>-<source>.md` and listed in the ledger's `unfolded`; **fold** then takes them in the order
they finished, each through the ledger matcher.
After each occasion skulkr prints a line, rewrites the report, and checks the stop rule:

    7/40 claude: 3 findings, 1 new; distinct 19; unseen ≈ 6.1; next-new 18%; $0.62; $1.84/defect, next ≈ $1.12 (limit $1.48)

`$/defect` is everything spent so far over the defects found; `next` is what the next defect should cost (below).
It stops once the combined estimate puts fewer than `saturate.stopUnseenPerKloc` (1) defects unseen per thousand
lines (fewer than one, where the lines cannot be counted), the chance that the next occasion's finding
is new falls under `saturate.stopNextNew` (20%; switched off by default, Mike, 2026-12-19), the next defect would cost over `--per-defect` dollars
(`saturate.stopUsdPerDefect`, 4× the going rate, below), another pass would take what this command has spent past `--usd`, or `--max`
occasions (`saturate.max`, 40) are in the ledger on its current code. The estimates and the price are the stop gates: one tripping stops the delve, or `saturate.stopGates` of them at once where it is higher (2026-11-29); the limit of occasions and `--usd` stop it alone. None of the estimates stops a ledger before `saturate.minPasses` (3, Mike, 2026-12-06; 5 before) occasions: at two, forge.vite.part1 read as saturated with its next-new chance at 100% (2026-11-26). Both limits count only passes since a spot fix or a landed fix run last changed the area's own files (the estimates count every pass), so a delve after a fix runs its minimum again rather than stopping after one or two. A landed fix run moves the ledger onto the landed code (`reviewAt`, recorded in its `fixMoves`; `src/scourMove.mjs`, 2026-12-06), as a spot fix does: before, the next delve re-read the code from before the fix. On weasel, 3 Codex passes over 8 areas a guided fix had just cleared found 115 new defects (4.8 a pass), 72 of them in code older than the fixes, against 27 (1.1 a pass) over 8 never-fixed areas; the progress line reads `2/40 (pass 7)` where the two counts differ (Mike, 2026-12-03). `scour delve <area> --passes N --force` runs exactly N passes whatever the gates and pass limits say, `--usd` still holding: for an experiment that needs a fixed pass count on an area the gates would stop (2026-12-06).

The combined estimate is Chao2 over every source's passes, unless Chapman between two sources leaves more unseen:
pooling treats Claude and Codex as one reviewer, which runs low while they find different defects, so then the unseen
count is Chapman's and the next-new chance the larger of Chao2's and Chapman's unseen share. The queue's price, Left and
Chance read the same estimate (Mike, 2026-12-04; `core.core.geometry` read 0.4 unseen pooled and 4.5 by Chapman).

**Next new and next yield.** Next new is one minus Chao's sample coverage: the share of the next pass's findings
expected to be defects no pass has found, not the chance it finds any. Next yield is the count behind it, the new
defects the next pass should find, read from what the area's last passes found, not from Chao2 (below, from
2026-12-19). It is the divisor of the next defect's price, and `ls`, the ledger panel, the live delve row, the Passes
table and the queues' Yield metric show it (Mike, 2026-12-11). It is a gate too, under `saturate.stopNextYield` (1), shipped
switched off (Mike, 2026-12-11): on weasel's 2,344 pairs of consecutive passes, a next yield under 1 was followed by
0.5–0.7 new defects found, half of those passes finding none, while passes under next new's 20% found more than those
over it. The next-new gate is switched off by default from 2026-12-19 (Mike): 145 of the 214 areas that first
went under its 20% went back over it within three more passes, and passes under it found no fewer new defects than
those over it.

**Found share.** The share of the defects an area is estimated to hold (`S / total`, Chao2's or Chapman's as above)
that its passes have already found. It is a gate under `saturate.stopFoundShare` (0.9), shipped switched off (Mike,
2026-12-11); the Stop gates chart draws it as the unfound share over its allowance, so it crosses 1 where the gate trips.
That chart's axis tops out at 16 times a gate's threshold, or past the highest figure drawn (Mike, 2026-12-18): unseen
defects per kloc start out hundreds of times theirs.
It is not the map's "saturation" color, which places the next defect's price between the going rate and the limit.

**Stop gates.** What stops a delve is the gates table (Mike, 2026-12-24; `src/stops.mjs`), kept as the agents table is
("Agents"): one for every project on this machine, `~/.config/skulkr/gates.json` (`SKULKR_GATES` names another), and a
repository's own rows over it, `gates.json` in its state directory. Its rows are the gates, `unseen`, `new`, `price`,
`yield`, `found`, and the spot fix pause `seen`, each `{ "on", "at" }`, and four counts: `need`, how many gates must trip at
once; `min`, the passes before any counts; `perDelve`, the passes every delve runs before one stops it; and `max`.

    { "yield": { "on": true, "at": 1 }, "price": { "on": true, "at": { "times": 4 } }, "need": 1 }

A file holds only the rows it sets. A repository's row is a whole one and stays its own until cleared, even where it equals
the machine's; every other row follows the machine's table, its later changes too, then the built-in rows: `unseen`,
`price` and `seen` on, `new`, `yield` and `found` off. A bad row is passed over.

`skulkr gates [--unseen N|on|off] [--new N|on|off] [--price $|Nx|on|off] [--yield N|on|off] [--found N|on|off] [--seen
N|on|off] [--need N] [--min N] [--per-delve N] [--max N] [--unset <row,…>]` lists the machine's table, or sets the rows
named, or clears them; `--tenant <name>` does it to that repository's rows, and `skulkr scour gates` to those of the
repository it runs in. The dashboard's **Stop gates** prefs tab is over both, as its Agents tab is, and keeps nothing in the
browser: until 2026-12-24 every repository shown shared one browser's copy. A drain or delve already going takes a change
at its next check (a second at most). At least one of the gates `need` counts stays on, in every repository a machine row
reaches; `need` never asks more gates than are on. The stop keys of the config's `saturate` (`stopSeen`, `minPasses`, `max`
and the rest) are what the stop rule reads the table through, and a config file that sets one is refused. The Stop gates
chart still draws a gate switched off, dotted and faint, as `<gate> off` (2026-12-11). `max`, a dollar cap and the spot fix
pause can stop a delve short of `perDelve`, and a delve's own `--max` below it caps it (Mike, 2026-12-15).

One gate stands apart: once a delve has found a single defect `saturate.stopSeen` times (5), it stops, even before
`minPasses`, so that defect is fixed before it fills later passes (2026-11-30); switching `seen` off turns it
off. See "Spot fixes".

A stop reason of `ready to fix`, on a ledger stopped before 2026-11-28, comes from a density gate since removed.

**Per thousand lines.** Areas differ in size by five times and more, so the unseen estimate is held to a density,
and `ls`, the report, the Scour page's ledger panel and Passes table, and its map lenses also give found, unseen and
spend per thousand lines. An area's lines are counted at the ledger's commit, every line of its files (blank and
comment lines included), once: a delve stores them as the ledger's `lines`, and a ledger without them keeps its
count in `lines.json` beside it. A pass costs much the same whatever an area's size: on weasel (2026-11-25), areas of
1,200 and 5,600 lines cost $0.66 and $1.18 a pass, while their reviews found 21 and 8 defects per thousand lines.

**The price of the next defect** is the average cost of the ledger's last three passes over the new defects its
next pass should find: what those three passes found, with a prior counted as one pass more, `(found + prior) / 4`.
The prior is half the new defects a pass found over the first three passes of every ledger of the project, pooled,
0.5 before any ledger has had three; with it, a run of empty passes prices high but never at Infinity. A defect
carried in from another area is no find of the pass that first sights it here. Under three passes it reads those it
has, and it has no price under two, counting, for a split's part or a carry's fresh receiver with fewer of its own,
the passes it inherited (docs/scour.md "Subareas").

Until 2026-12-19 the divisor was Chao2's expectation (the chance a finding is new, times the sightings a pass makes,
times a calibration factor) and the cost averaged five passes. Replayed over every recorded pass on 2026-12-17
(Codex-only areas, each given its first three passes, the passes then picked by each order for the money the gates
spent), the recent rate found more: weasel 443 new defects against Chao2's 417 and the gates' 356, blits 877 against
826 and 593, windease 3,320 against 3,179 and 3,180. Its rank correlation with the next pass's new defects per dollar
was the highest of the orders tried (blits 0.46, windease 0.22); the chance of a new finding as an order did worse
than random in blits and windease. Mike, 2026-12-17: "i wouldn't consider any area to be \"finished\"; anything that
happens to land on those criteria probably did so by accident and would fall back off of it given another pass." The
queue's price and order, the going rate, and the per-defect limit, which is a floor on new defects per dollar, all
read this price, so the stop rule is that floor, the pass limits and a budget (Mike, 2026-12-19). It overturns a
reading of 2026-11-25, on 212 of weasel's passes, that a trailing price over $3 was followed by passes finding defects
at $1.37: the trailing rate then had no prior and five passes.
Next yield can be over Left: 42 of onto's 85 areas on 2026-12-24, most of them three passes deep. Capping it at Left was
replayed that day over the 7,290 recorded passes past an area's third (`scripts/nextYieldReplay.mjs`) and not adopted: picking areas by the
capped price found fewer new defects at half the money on weasel (5,724 against 5,932), blits (1,200 against 1,234), windease
(2,665 against 2,777), onto (111 against 119), and perch (163 against 201). Where it was over Left, weasel's next
pass found 2.0 new, against a next yield of 2.6 and 1.5 left. onto's young ledgers are the exception on size, not order: 1.1 found against 3.9.

On weasel, a fresh area's first five passes found defects at about 40¢ each, passes 16–20 at about $2.60
(2026-11-25), and every ledger that ran to the old stop rule ended with its next defect priced at $1.30–3.60.

**The per-defect limit** is dollars (`saturate.stopUsdPerDefect: 2.5`, `--per-defect 2.5`) or a multiple of the
going rate (`{ times: 4 }`, `--per-defect 4x`), which is the default: never pay more than four times what a defect
costs elsewhere in the project (2026-11-27; 3× on 2026-11-26). The **going rate** is the median next defect in the project: each area's
own ledger with two passes or more at its price, and, while any area of the partition has fewer, no more than the opening price.
The median, not the cheapest (2026-12-05): one area's run of cheap Codex passes set the cheapest at $0.19, a third of the rest.
So while fresh areas remain the limit sits at four times the opening price ($1.48 on weasel at 37¢), and it rises by
itself once every area has been delved and the cheap defects are gone. It is priced again before each pass, and the
progress line, `ls --json`'s `limit`, the stop reason and the Scour page say what it is and how it was set.

**Pricing by source** (2026-12-06). Every price is for the reviewers the command runs (`--sources`, else
the agents table's delve sources): a ledger's next defect costs the average of its last five passes by those sources, the opening
price pools each ledger's first five passes by them, and the going rate is the median over the areas they have delved.
The new defects a pass should find stay the area's, whoever found them. A ledger they never ran on is priced by every
pass, and a source with no ledger of its own goes by every source's. On weasel (2026-12-06) a Codex pass cost $0.23
and found 3.2 new defects, a Claude pass $0.91 and 1.1: one pooled rate put the limit at $0.86, where Claude's own
is $2.48 and Codex's $0.24.

**Pricing by density.** `saturate.priceBy: 'kloc'`, or `--price-by kloc` on `scour next`, `delve` and `run`, prices the
next defect per defect per thousand lines: its price times the area's lines over 1,000, what the next pass costs for
each defect per thousand lines it removes. A pass costs much the same whatever an area's size, so a big area finds
more defects a pass, reads cheaper per defect, and delves on past a small area of the same density; per defect/kloc
the two read alike (2026-11-27). Everything priced moves to that unit: the going rate is the median such price, a
dollar `--per-defect` is read in it, `3x` is three times that going rate, and `scour run` orders areas by it. The
opening price pools spend over defects per thousand lines from the first five passes of ledgers whose lines are
known; where none has five passes yet, it is `openingUsdPerDefect` scaled to the median known area (0.40 × 3,000
lines / 1,000 = $1.20), or the dollars as given where no area's lines are known. An area whose lines are unknown has
no price, so the price limit never stops it, though the other rules still do; the progress line says
`unpriced, lines unknown` and the report says so too. The progress line, stop reason, report, `ls`, and the Scour
page's "next defect/kloc" and "limit/kloc" name the unit (`$4.10 per defect/kloc (3× the $1.37 going rate)`), and
`ls --json` gives each ledger `priceBy`. The Passes table's next-defect column stays per defect. The default,
`'defect'`, is the price above.

**Choosing the next pass.** `skulkr scour run` delves several areas within one budget, `--usd`, sending each pass
where `--by` says. The candidates are the areas named, else every area of scour's partition (its areas cut into
subareas where `saturate.subareas.arms` says, docs/scour.md "Subareas"), which needs `--usd`. Each area still stops by
its own rule. Wherever `run` orders areas by price, bumped areas go first, newest bump first. Over every area, tiers
apply ("Tiers"): areas go by priority first, a priority 5 one stops at `saturate.minPasses` passes, and an `off`
one is left out.

| `--by` | Each pass goes to |
|---|---|
| `finish` (default) | The areas in turn, each until its stop rule holds: the named ones in the order given, otherwise as `cheapest` orders them. |
| `cheapest` | The area whose next defect costs least. An area with under two passes is priced at the opening price: what new defects cost over the first five passes of the project's ledgers pooled, else `saturate.openingUsdPerDefect` (0.40). An area a fix run has landed for goes after every area still on its first cycle (2026-11-28); an incomplete delve (a pass or more, its stop rule not yet holding) goes ahead of any area never delved, so a begun ledger finishes before new ones open (2026-11-28); within each, a tie goes to the area with the most defects known per thousand lines (2026-11-27). |
| `spread` | Each area until it has `--passes` (10), in the same order as `finish`; about 74% of what weasel's ledgers found came by pass 10. |

A fresh area's first pass has no price of its own, so `--usd` can be overspent by that one pass. A `run` over named
areas keeps those still to delve as its plan, which the Scour page's Delve queue lists first; an area another process
holds is skipped.

Every line a delve, fold or ingest prints also goes to the ledger's `scour.log`, each led by its time, started over by
the next process to take the ledger. `ls --json` gives each ledger a live process holds `running`: its pid, when it
took the ledger, what it does, the delve's `--max`, each job it has out (the occasion, the step, the newest log line and
onto's progress counter), and the end of `scour.log`; null otherwise. The dashboard's Scour page shows these above the
ledgers (2026-11-25).

Its `account` names the Claude account the process's jobs run under, shown as a badge on its card: the lease records
the config directory its last job here started under ("Agents", "The account"; for a session or a fleet run, the process's
`CLAUDE_CONFIG_DIR`, else `~/.claude`), and `.claude-<name>` reads as `<NAME>`, plain `.claude` as none.
`~/.config/skulkr/accounts.json` (`SKULKR_ACCOUNTS`) overrides a label by the directory's path or name, an empty one
hiding it (2026-11-30). A process whose jobs run on Codex (a fix run's fixers by the agents table, or a delve whose
every source runs on Codex) is badged `GPT` instead (2026-12-04; sources
2026-12-05).

**Which commit.** A new ledger freezes at `--at <sha>`, else at `main`'s tip. Give `--at` when reports already made
elsewhere were made at a fixed commit: every occasion must review the same code for the cross-source estimates to
mean anything. Run it again to go on from where it stopped: it resumes the ledger at its own commit, however far
`main` has moved since, and refuses an `--at` naming another one. A settled spot fix that landed moves the commit its
passes review to `main`'s tip then (the ledger's `reviewAt`), while its `commit` stays its identity. `--fresh` moves
the ledger aside to `<state>/scour/<area>.<commit>` and starts a new one; `skulkr scour rm <area>.<commit>` deletes an
old one. A review that never finishes is kept beside the ledger as `unfinished-…` and not counted.

### Fixing

**Fix runs.** `skulkr scour fix <area>` plans the area's open defects into batches (`src/scourFixPlan.mjs`): defects
join one batch when they share a file a fix would touch or a stated cause, never by severity, up to `--size` (16).
Open means no fix run has settled it, the registry does not record it fixed, and no ruling dismissed, filed or fixed
it; a design-sized defect is set aside to ask unless a `fix` ruling cleared it. Each batch runs through a round's fixer
job, its verify and up to two repairs, and stacks on the last batch that applied and verified, so the area's newest
branch holds every fix and lands alone. Without `--fleet`, fixers run on this machine and their verify on the fleet. The run
holds the ledger, so no delve takes the area meanwhile. Once its batches end it lands that branch through the rounds'
batch with conflict repair, gate, capstone and fast-forward of `main`, committing its record, the area's ledger and the
registry; runs that reach their landing while another waits for the merge lock land in one batch,
gated once. docs/scour.md "Building the fix stage", "Landing" and "Verify pool" have the rest.

**The fix queue.** Queued areas go in this order: bumped ones first; then areas no fix run has landed for; then areas
whose delve stopped with at least `saturate.fixFirstMin` (3) open defects; then the most open defects; then queued
order. A delve that stops by its rule with defects open queues its area at the end, below the cut (Mike, 2026-12-04).
An area tiered `off` is never taken from the queue, and a fix run started by hand takes its area off it. `fix ls`
and the drain: docs/scour.md "Fix queue".

**Spot fixes.** A delve stopped by `stopSeen` in an area with fewer than `saturate.spotWhole` (3) open defects starts
`skulkr scour fix <area> --defects <id> --spot` as its own process; one with more is queued whole at the head of the
fix queue. Once the defect is fixed or ruled closed, its earlier sightings stop counting toward the gate and the area
can delve again from its place in the delve queue. With `saturate.spotFix: 'hand'` (`'run'` by default) no spot fix run starts: the area is held
on the fix queue until a ruling closes the defect. `saturate.handFixes` describes batches fixed by hand for the Scour
page. docs/scour.md "Spot fixes" and "Spot fix rounds" have the rest.

**Rulings.** `skulkr scour rule <area>` lists what on the area awaits a ruling, and `skulkr scour rule` alone lists it
for every area: each fix run's `question` and each
design-sized defect set aside to ask. `skulkr scour rule <area> <ids…> <ruling> --why "…"` records one per id as a line
of `<record.dir>/scour/rulings.jsonl`, committed alone on the branch the project's checkout has out; the last line on a
defect stands, and a fix run started after it outranks it. A ruling made while a fix run is out in its area leaves
that run's batches as they were handed out, a defect in one still `fixing`; it takes hold once the run ends, over the
run's verdict (2026-12-05).

| Ruling | Means | Needs |
|---|---|---|
| `fix` | Back to a fixer; a design-sized one is batched, its `why` handed over as the direction | |
| `dismiss` | Not a defect, closed | |
| `filed` | Tracked elsewhere, closed | `--in <where it is tracked>` |
| `fixed` | Fixed outside a fix run, closed | `--in <the commit that fixed it>` |

The registry reads rulings and committed fix records at its next rewrite ("The defect registry"); a defect takes the
last word on its newest ledger sighting.

### Experiments

`--experiment <name>` on `scour delve`, `scour run`, `scour fix`, or `scour drive` tags each area the job starts on as
part of that experiment; the dashboard's queue panels show a beaker after a tagged area, its name on hover. For a job
already running, `skulkr scour experiment <area> <name>` tags it from the ledger's newest pass, or from an earlier one
with `--from-pass N`; `<area> --clear` removes the tag, and `<area>` alone says what it carries. The tag is
`experiment.json` beside the ledger, never a field of it, so tagging a live delve cannot race its ledger writes, and
it stays until cleared (2026-12-06).

### Ledgers

`ingest` files a report written elsewhere, in any Markdown shape, as one occasion (Codex's
`skills/skulkr-review-saturation`, linked into `~/.codex/skills/`, ends each area this way). It only stages the report
in the ledger's unfolded list: no worktree, no matcher, a file write (Mike, 2026-12-04, after a batch of 188 ingests,
each checking out the whole tree and running the matcher, took the machine to load 214). The area's next delve, or
`scour fold`, matches it: the matcher reads it whole and lists its findings itself. A multi-pass audit whose passes shared context counts as one occasion, not one per pass,
since its passes were not independent. A report taken at a commit other than the ledger's (`--at`) is filed all
the same, at the ledger's commit, its occasion's `reviewed` naming the commit it read (2026-12-03). A report on an area scour has cut goes to every part, each copy holding the findings
in that part's files, dealt by the first file each cites (`scourIngestSplit.mjs`), and the text citing no file shared by all; a finding citing
only files outside every part is left out and named (2026-12-03). An area may take any number of reports from one source:
ingest is an intake path like any other, not one occasion per source. An area whose tier is `off` takes no report, a cut area's `off` parts none of their share, unless `--force` (2026-12-04). A part given none of the report's findings folds it with no matcher, as a pass that found nothing. `ls` lists every ledger with its estimates, cost and defects (`--json` for the
dashboard's Scour page: `ledgers`, `queue`, every area `scour run` would delve in its order, numbered on the page's map,
`fixQueue`, `bumps`, `subareas` and more); `ls --ids` prints only the names of areas with a ledger, in the state
directory or landed, holding an occasion from `--source` (any, without it), so a reviewer that must stay blind to the
ledgers can skip areas already done; `areas` lists scour's areas at `main` (or `--at`), subareas included, with their lines and files, or prints the files of those named, the list a reviewer outside skulkr reviews from, since a cut partition area has no ledger of its own; `report` rewrites the report file from the ledger; `rm` deletes the ledger.

`import` builds a new ledger, at `--at`, from a saturation experiment run by hand, every occasion a Claude review.
Its directory holds:

| File | Holds |
|---|---|
| `reviews/NN.md` | occasion NN's raw report, copied into the ledger's `reviews/` |
| `occasions.json` | `{ "1": [findings, costUsd, minutes], … }`, occasions numbered 1 up with no gap |
| `sightings.json` | `{ "1": ["V1", "V2"], … }`, the defects each occasion reported |
| `defects.json` | `[{ "id": "V1", "claim", "where", "severity", "source"? }, …]` |

The defects become `D1`, `D2`, … in the order of their ids' numbers (`V2` before `V10`), each keeping its old id as
`imported`. A defect no occasion sighted, found only by another source, is kept with no sightings and that `source`;
it counts in no estimate, and the defect table marks it `found only by <source>`. `import` refuses over an existing
ledger unless `--fresh`.

**Triage fields.** A scour's reviewers are asked, by `briefs/scourTriage.md` after the reviewer brief (the config's
`briefs.scourTriage` replaces it), to give each finding `fix:`, `size:`, `cause:` and `confidence:` lines beside its
`scenario:` and `severity:`; the matcher takes the same from an ingested report where it states them. A ledger defect
keeps them from its first report, and each later sighting merges in: the highest severity, the union of `fix` files,
the largest size, the strongest confidence, and the first scenario and cause given. The registry carries them as a
defect's `triage` (2026-11-25), and a fix run's triage batches by them. Round reviewers are not asked for them.

**The ledger matcher** runs on the agents table's `fold` row (Claude on opus, built in; `--matcher <harness>` on
`delve`, `run`, `fold` or `ingest` for one command, 2026-12-04, on that harness's first row in the table), stopped at `budget.ledgerMatch` dollars (3), with
its own brief, `briefs/ledgerMatch.md` (the config's `briefs.ledgerMatch` replaces it). Its rule: the same defect is
the same wrong behavior at the same code, however worded; a finding that covers two ledger defects sights both; a
different trigger needing a different fix is a new defect. A reply that does not account for every finding exactly
once, or names a defect the ledger lacks, is asked for once more; a second bad reply stops the run loudly, the report
left unfolded and nothing recorded from it. `skulkr scour fold <area>` folds what is left unfolded, and every delve
folds it first (2026-11-25). A landing leaves unfolded reports out. The first review of an empty
ledger needs no matcher: all its findings are new.

**The ledger** lives in `<state>/scour/<area>/` (`saturation/` before 2026-11-25, moved there by the first `skulkr scour` command run after): `ledger.json` (the commit, the area's files and lines, each occasion's
source, model (from 2026-12-24), kind, findings, cost and minutes, each distinct defect with the occasions and sources that saw it, and its
spot fixes) and `reviews/<NN>-<source>.md`, each raw report as it came. Every estimate is recomputed from these, never
stored. A subarea's first ledger takes its parent's defects, open and closed (docs/scour.md "Subareas").

**Landing a ledger.** The ledger lives in the state directory, on one machine. `skulkr scour land <area>` (or a
set-aside `<area>.<commit>`) commits it to the project's `main` as `<record.dir>/scour/<area>/<commit>/`, holding
`ledger.json`, `report.md`, and the raw reports its occasions name under `reviews/`, and rewrites `<record.dir>/defects/`,
on a branch `<prefix>-scour-<area>` from `main` that `main` fast-forwards to under the merge lock, then pushed as
`git.push` says. Several areas, or `--all` for every ledger with occasions, land in one commit on `<prefix>-scour`
(2026-11-25); `--all` leaves out, and names, any ledger a running scour holds, such as a fix run's (2026-11-27). A
fix run's landing lands its area's ledger too, since the registry closes only defects it holds (2026-11-29). A fix run landed by hand, stopped at ready and merged by the repository's own batching, is recorded by `skulkr scour land --hand` (docs/scour.md "Landing", 2026-12-23). A ledger landed under `<record.dir>/saturation/`, as every one was before 2026-11-25, is still read there, and moves to
`scour/` in the commit that next lands it. Landing the same ledger again replaces that directory, so it can land part way and land again when it
stops; a ledger already landed unchanged commits nothing. When `main` cannot fast-forward (the main checkout off
`main`, uncommitted changes to files the landing changes, or any uncommitted change where `main` moved and the
landing takes a merge commit), the branch is kept and named; uncommitted edits elsewhere ride along (2026-12-07). Rounds' history, calibration and queue read no
landed ledger; the registry does.

**The report**, `report.md` in the ledger's directory, holds the yield by occasion
(findings, new, distinct, the running estimate, and the cost so far per distinct defect, `$/defect`), the estimates, and the merged defect table. Its three estimates
answer different questions:

| Estimate | What it is | When to trust it |
|---|---|---|
| Chao2 per source | Chao2 over one source's occasions alone, on the current code as below: from how many defects it found once (Q1) and twice (Q2) | A floor for what that reviewer can find, never the area's total: reviews by one model resemble each other, so they miss the same defects every time and the estimate runs low |
| Chao2 combined | The same over every occasion, inherited ones included: a spot fix discards none (Mike, 2026-12-03, reversing 2026-12-02's cut to the passes since the code moved; a weight can come later if closed defects swell it); drives the stop rule | Better than either source's alone, still low while one source dominates the occasions |
| Chapman across sources | Each source's union of defects as one list, and their overlap; every pair with more than two sources | Better while the sources find different kinds of defect, since they then err independently; meaningless while one source has only an occasion or two |

## The service

`skulkr service` runs nights as a long-running service, for the project its config names or, with none named, for
every registered tenant (see "Tenants"). For each project it starts a run by itself at
`schedule.startAt` unless one is live or one has started since then that day (one started by hand after midnight
does not count as that evening's), or keeps rounds coming in continuous mode (see "Continuous rounds"), and answers
requests, one JSON object a line on stdin, each echoing its `id`:

| Request | Reply |
|---|---|
| `{"ping":true}` | `pong`, skulkr's commit (`build`), and the tenants hosted; with `tenant`, that project checkout's commit |
| `{"status":true}` | `runs`: every live run's round, step, areas, flags, dollars used against its cap and per area and per file (`usdPerArea`, `usdPerFile`), and `behind`, what a waiting one waits for; `last`: the summary of the run that ended last; `continuous`: the mode, what the next round waits on (`next`), and `nightUsd`, `spentUsd`, `leftUsd`, `estimateUsd`, and `estimateUsdPerArea`; `queues`: the round in its model steps (`model`) and the fleet queue's holder and waiters (`fleet`) |
| `{"plan":true}` | what a run started now would pick |
| `{"start":true}` | starts a run now, beside any already running; takes `areas`, `only`, `nodes`, `capUsd`, `budget` (`{review, match, fix}`), `merge: false`, `sweep: true`, `anyway: true`, `trial`, `fixOnly` (`true` or a list of areas), and `resume` (a round number; `{"resume":N}` alone does the same); answers `started: false` and `error` when its run could not be spawned |
| `{"start":true,"continuous":true}` | turns continuous mode on until the night's `stopAt`, and starts its first round if the queues and budget allow; takes no other field. `"continuous":false` turns it off |
| `{"stop":true}` | with `round`, that run; without, every live run and continuous mode until the night's `stopAt`: no new jobs start, running ones finish, then each run patches, batches, and records what completed |

Every request but a bare `ping` may carry `tenant`, the project it is about, and every reply to one names its
`tenant`. Without one it means the only tenant, and is refused when there are several.

Starting or restarting the service never starts a run, nor stops one: each run is a process group of its own and
keeps going when the service that started it exits, and a restarted service finds it on disk and reads its latest line
from its night log. Its first tick only arms each schedule; continuous mode, if on, starts its next round from the
tick after. Anything that keeps a process alive and owns its stdin can host it (launchd, systemd, tmux); under
onto, as the service `skulkr` hosting every registered tenant, on the machine holding their checkouts:

    onto sync --in skulkr orochi                     # from ~/src/skulkr
    onto service up skulkr --in skulkr --here --prefer orochi --env SKULKR_BIN=$HOME/src/skulkr/bin/skulkr.mjs \
      --about "Runs the nightly blind-pair audits of the registered tenants." -- bash -lc 'exec node bin/skulkr.mjs service'
    onto call skulkr '{"id":1,"status":true,"tenant":"myproject"}'

`--env SKULKR_CONFIG=<a config>` makes it host that project alone instead.

`SKULKR_BIN` makes each run start from the skulkr checkout rather than the service's synced copy, so a change to
the pipeline reaches the next run without a sync.

## Stranded rounds

A round is stranded when its batch branch is unmerged into `main`, no live run owns it, and it was not abandoned: a red
gate kept it, or `--no-merge` did. A round started past one plans from a `main` without its fixes, so its estimates
are out of date, its reviewers can re-find what the stranded fixes closed, and its batch drifts further from the
stranded one, so each merges worse. While more rounds are stranded than `maxUnmergedRounds` (default 0) allows,
`skulkr night` refuses to start one and names them (`--anyway` starts it regardless; `--dry` and `--resume` are not
held), and continuous mode waits, its `next` saying why. Land, delete, or abandon the batch to let rounds start again.

An area an earlier round's unmerged `audit<N>-<area>` branch holds stays out of the queue until that branch lands or is
deleted. The map gives it `locked`, that round, unless a live run holds it, and the dashboard draws a padlock in its
cell's bottom-right corner, at the queue number's size, left of any pin.

## Continuous rounds

A round's model work (reviews, matches, fixes) is cheap on fleet CPU and bound by spend; its gate is one suite-sized
fleet run. Continuous mode overlaps the two, keeping a tenant's rounds coming through two queues:

| Queue | Holds | A round waiting on it |
|---|---|---|
| model | at most one round per tenant in its model steps (`freeze`, `review`, and a capstone `repair`) | the next continuous round starts once the last reaches `patch`, and not while a round's capstone repair runs |
| fleet | at most one gate per tenant, across every run of it however started (each tenant's own queue) | sits at step `fleet-wait`, its status `behind` naming the holder |

The fleet queue is on disk, in `~/.local/state/skulkr/fleet/` (`SKULKR_FLEET` names another): `gate.lease` is the
holder, a lease like the slots', and `waiting/` holds a ticket per waiting run, taken oldest first. A run whose
process has died loses its lease and its ticket, and so does one written before the machine last booted, whose pid
another process may hold now.

Continuous mode is on between `startAt` and `stopAt` when the config sets `schedule.continuous: true`, or from a
`{"start":true,"continuous":true}` request until the night's `stopAt` or a bare `{"stop":true}`, which also turns
off the config's mode for the rest of that night. A request's mode is kept in `<state>/continuous.json`, so it
survives the service restarting. It needs `budget.nightUsd`: with none, there is no continuous mode, and a config
asking for it keeps the plain scheduled start.

Each tick (every 30 seconds) the service starts a tenant's next round when all of these hold:

- the mode is on, and the tenant is not read-only;
- no round of the tenant is in its model steps, or started and not yet claimed, and no other tenant's is;
- the night's spend plus the next round's estimate stays within `budget.nightUsd`;
- no more rounds are stranded than `maxUnmergedRounds` allows (see "Stranded rounds").

The night, for the budget, runs from one `stopAt` to the next, so a round started in the afternoon counts against
the coming night. Its spend is every round started in it, from `status.json` while live and `summary.json` after, or
the last `status.json` of one that died without a summary (run directories from the last day are never pruned). The estimate is `areasPerRound` times the mean cost per
finished area of the last five rounds, or `areasPerRound × budget.areaGuessUsd` before any. Each continuous round
runs with `--cap-usd` set to the night's budget left or its own cap (`budget.areaCapUsd` × `areasPerRound`, else `budget.capUsd`), whichever is less. A continuous round that
claims nothing, fails, or cannot start ends the chain for the night, noted in `<state>/continuous-idle.json` so a
restart does not resume it; a request turning continuous mode on clears it. `stopAt` still stops every continuous round dispatching.

## Tenants

One skulkr host can serve several projects, its *tenants*. Each keeps its own config and state; the registry,
`~/.config/skulkr/tenants.json` (`SKULKR_TENANTS` names another), lists them as `[{ "name", "config" }]`, the config an
absolute path.

    skulkr tenants ls [--json]                          # the registered tenants
    skulkr tenants add <config> [--name n] [--read-only] # name: the config's own `name` unless given
    skulkr tenants rm <name>

Every command takes `--tenant <name>` beside `--config` to name a tenant's config (`skulkr map --tenant weasel`).

`skulkr service` with no config named hosts every tenant in the registry, reread every 30 seconds and before each
request, so one added while it runs is picked up without a restart, and a tenant's config edited while it runs is
reloaded, keeping the runs it started (a module the config imports keeps its first version until a restart). Each tenant keeps its own `schedule.startAt`.
Rounds of different tenants never do their model work at once, since they share the fleet's slots: a tenant due, or
asked to start, while another's round is in its model steps waits until that round reaches its patch step (or ends
its capstone repair), and its
`status` reply lists that under `waiting` (`behind` names the tenant it waits on), beside `nextStart`, its next
scheduled start. A scheduled start still waiting at its own `stopAt` is skipped until the next `startAt`. Each tenant's gates take turns in its own fleet queue, so one tenant's gate never waits on another's. A tenant's own rounds may still run beside each other
when started by hand. A tenant added `--read-only` is shown and its live rounds hold the fleet like any other's, but
the service never starts or stops one: its rounds run under another service.

On the machine this was extracted on, weasel is registered from its own `.skulkr/config.mjs` (state
`~/.local/state/weasel-skulkr`), read-only since 2026-11-25 so the service starts none of its rounds ("Moving weasel over").

## Codex permissions

A Codex session driving skulkr on a project writes outside its own workspace: the project's `.git` (which Codex's
sandbox keeps read-only even inside the workspace), its `.worktrees/`, the tenant's state, its gate queue
(`~/.local/state/skulkr/fleet/<name>`) and churn cache (`~/.cache/skulkr/<name>`), and the homes skulkr's own jobs write (`~/.config/onto`, `~/.codex`, `~/.config/anthropic`, `~/.config/skulkr`). Without a grant, each of those
stops the session to ask. `skulkr grant` writes the grant into Codex's config (`$CODEX_HOME/config.toml`, else
`~/.codex/config.toml`); `skulkr init` and `skulkr tenants add` run it too:

- the project's main checkout trusted, under `[projects."<root>"]`;
- each path above `"write"` in the default permission profile's `filesystem` table, the main checkout and its Git
  common directory included, and the profile's network on;
- where no profile of your own is the default, a `skulkr` profile extending the default (`:workspace` when unset)
  made the default.

Nothing else in the file changes, and granting again changes nothing. Where chezmoi manages the file (not as a
template), `chezmoi add` brings its source in line, since Codex writes the file itself and an apply from a stale
source would undo the grant.

## The dashboard

`dashboard/` is a standalone Vite app that draws the treemap of areas, the live runs' lanes, the rounds and calibration charts, the
jobs feed, the queue, and an area's defects. Its dev server lists the tenants at `api/tenants` (`skulkr tenants ls`,
or with none registered the one project `SKULKR_CONFIG` or the working directory names), and serves each tenant's
map at `api/t/<name>/map` and an area's defects at `api/t/<name>/area?id=<area>`, by running `skulkr map` and
`skulkr defects` with `--tenant` (which refuses an id not in the partition). An area's defects list a round its reviewers
have not been matched in yet by each reviewer's findings so far, `reviewing`: a finished reviewer's findings file, else
its log's finding lines. `api/t/<name>/events` pushes the map to the page after each build that changes it, built with `skulkr map --cached-jobs`
(the fleet listings as `skulkr fetch`, run by the server while a page watches, last kept them), and the ids
of areas whose files a running round wrote, so an open defects list asks again (2026-11-25). A POST to `api/t/<name>/pin?id=<area>&on=1`
(or `on=0`) runs `skulkr pin` (or `unpin`) and answers once the map is built again (see "Tiers"). The page's title is a menu of the tenants; the one shown is in the URL hash
(`#weasel`), and each viewer's last choice is remembered. The Scour page is the default (`#weasel/scour`); the audit map
is `#weasel/audits` (2026-12-01). A slider above the audit treemap shows the areas as they stood after
an earlier round, from each area's `lastByRound` (see "History follows files"), the round after an `@` in the hash
(`#weasel@41/audits`; `#weasel@41`, naming no page, still opens the audit map). `dashboard/README.md` says how to start it.

A frozen copy of it, over weasel's audits, is at [michaelbaker.tech/skulkr](https://michaelbaker.tech/skulkr/).
`skulkr map [--out <file>]` writes the same JSON for anything else that draws it.

### Area icons

The config's `icons` puts an icon in the middle of each area's tile, at one size on every tile and left out of a
tile too small for it. It is an object, or a function of `{ root }` (the project root) answering one:

```js
icons: {
  areas: { ui: 'ui', 'ui.menu': 'menu', 'apps.lab': null }, // an area id or a group's id prefix → an icon name
  packageOf: (file) => /^packages\/([^/]+)\//.exec(file)?.[1] ?? null, // the package a file lies in
  packages: { ui: 'ui', geom: 'geom' },  // a package's icon, or a function of its name
  glyph: (name) => bodies[name],          // an icon's SVG body on a 20×20 viewBox, stroked in currentColor
},
```

The `areas` key that is the area's id, else its longest dotted prefix, names its icon; `null` there means none.
With no key matching, an area whose files all lie in one package by `packageOf` takes that package's icon, and an
area spanning two takes none. The map carries each named icon's glyph once, in `icons`, and each area's icon name.
weasel's (its `scripts/audit/icons.mjs`) reads `PACKAGE_ICONS` from `apps/site/releaseIcons.ts` and the glyphs from
the `icons.table.json` files its icon generator writes, as text, so nothing of weasel is imported or built.

## The menu bar item

An optional macOS menu bar item shows the rounds running across every tenant: a badge counting them, a line each with
its step and spend against its cap, its latest log line under it, each tenant's last finished round with its report,
and a link to the dashboard. It needs [perch](https://github.com/orochi235/perch) (`brew install orochi235/tap/perch`).

```sh
npm run menubar:install      # links `skulkr` into ~/.local/bin, then perch builds the item and hands it to launchd
npm run menubar:uninstall
```

Its wording comes from `skulkr menu` (`src/menu.mjs`), which asks the service for each registered tenant's status
the way `onto call` does, so it reads like the dashboard; `menubar/menubar.yaml` only lays the lines out. The service
it asks is `SKULKR_SERVICE`, else `skulkr` (as "The service" brings it up), and the dashboard it links is
`SKULKR_DASHBOARD_URL`, else `http://localhost:5214/`. perch writes only the `PATH` you install from into the item's
LaunchAgent, so install from a shell where `node` and `onto` resolve, and set either variable in `menubar.yaml`'s
`run` (`[env, SKULKR_SERVICE=skulkr-myproject, skulkr, menu]`).

## Where things go

| What | Where | Bound |
|---|---|---|
| A run's log, job outputs, and runner logs | `<state>/nights/<start>-round<N>/` | the newest `keepNights`, and any a run's status or summary still names; older ones are deleted when a run starts |
| A run's claim, status, stop request, and summary | `<state>/runs/<N>/`: the directory is the claim; `status.json` (with its pid) while it runs, `stop` when asked, `summary.json` when it ends | the newest `keepNights`, never a live one nor one started in the last day; pruned when a run starts |
| Each commit's lines changed, for `staleLines` and calibration's `lines` | `~/.cache/skulkr/<name>/churn.json` | only the commits after the oldest pass asked about: any area's last pass, or the first of a pair of passes; rewritten without the rest on each build that adds one, and dropped when the partition's `roots`, `extensions` or `exclude` change |
| The dashboard's last map and Scour ledgers, answered at once on a reload | `~/.cache/skulkr/<name>/map.json` and `saturation.json` | one file each per tenant, overwritten by each good build (about 2 MB for weasel's ledgers) |
| A scour ledger | `<state>/scour/<area>/`: `ledger.json`, `reviews/`, and `jobs/` while an occasion runs | `saturate.max` occasions; each occasion's job outputs deleted once it is recorded; `skulkr scour rm <area>` deletes the lot. `--fresh` moves an old ledger aside to `<area>.<commit>`, kept until `rm <area>.<commit>` |
| A local model's scan | `<state>/scan/<area>/<time>/`: each bundle and reply, `leads.json`, and `report.md`; once judged, `verdicts.json`, and each Claude job's files under `scour/` | one directory per scan, a few hundred KB; delete them by hand |
| A landed scour ledger | `<record.dir>/scour/<area>/<commit>/` in the project, committed to `main` | one directory per area and frozen commit, replaced by each landing of it; at most `saturate.max` reviews |
| The defect registry | `<record.dir>/defects/<area>.jsonl` in the project, committed | one line per defect, rewritten whole at each record commit and landing |
| The index | `<record.dir>/cache/skulkr.db` in the checkout, ignored by git | one file, replaced whenever the record changes |
| Node tree leases | `<state>/slots/<node>/<tree>` | deleted as each job ends; one whose pid is dead is taken back |
| The local runner's clones | `<state>/trees/t<k>` and a lease beside each | one per job running at once; reused, never more than the most jobs ever run at once (local fixers' included) |
| The local runner's job records, for the dashboard | `<state>/local-jobs/`, a file per job | deleted after 7 days, as each job starts and as `jobs()` reads them |
| Locks | `<state>/plan.lock`, `<state>/merge.lock` | one file each, deleted on release |
| The fleet queue | `~/.local/state/skulkr/fleet/`: `gate.lease` and a ticket per waiting run in `waiting/` | the lease deleted on release, a ticket when its run takes the gate; a dead pid's of either is cleared |
| Each Claude account's limits and holds | `~/.local/state/skulkr/quota/<account>/` ("Quota") | a few small files per account, each overwritten in place |
| The account the dashboard runs as | `~/.local/state/skulkr/dashboard.json` ("Agents") | one file, rewritten as the dashboard starts |
| Continuous mode asked for | `<state>/continuous.json` | one file, rewritten by each request |
| Continuous chain ended for the night | `<state>/continuous-idle.json` | one file, rewritten when a continuous round claims nothing, fails or cannot start, removed when a request turns the mode on |
| Worktrees | `.worktrees/audit<N>-frozen-night`, `audit<N>-am-<area>`, `batch-<date>-audit<N>`, and `batch-<date>-audit<N>-conflict` while a conflict repair runs, in the project checkout | removed when the run ends, except a red batch's, which the report names |
| Node trees | `<name>-skulkr-r<k>`, `<name>-skulkr-f<k>` on each node | a fixed set; each job clears its own output |

`<state>` is the config's `state`, by default `~/.local/state/skulkr/<name>`.

## Moving weasel over

weasel's own copy (`scripts/skulk/` and WeaselDraw's audits page) was deleted from weasel on 2026-11-20, and its old
state directory is gone. Its config ran from this repository's `examples/weasel.config.mjs` until 2026-12-19 (Mike: "move
it into weasel"), when it moved to weasel's `.skulkr/config.mjs`, its adapter (`sweep.mjs`, `steps.mjs`, `icons.mjs`),
briefs and guided-run steps to weasel's `scripts/audit/`, and the adapter's own tests with them. Its `root` line went:
unset is the repository holding the config. The partition and the dry-run plan came out identical under both.

`examples/weasel.config.mjs` and `examples/weasel/` stay here as a frozen copy: skulkr's tests use them as a real
project's config, and the fleet that runs them has no weasel checkout. A change to weasel's live config reaches them
only when copied. Left: the service starts weasel's rounds only once it is registered without `--read-only`.

## Developing

    npm install
    npx vitest run --maxWorkers=1 src/<file>.test.ts   # one file
    npm run typecheck

The tests are in `src/`, `test/`, and `examples/`.
