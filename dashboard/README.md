# skulkr dashboard

A live page of each tenant's audit rounds: the areas as a treemap shaded by what the audits estimate is left, every
running round's lanes, the rounds chart, the jobs coming back, the queue, and an area's defects. Its data comes from
the pipeline's CLI (`../bin/skulkr.mjs tenants ls`, `map` and `defects <area>`), which a small Vite plugin
(`server/plugin.ts`) runs on each request at `api/tenants`, `api/t/<name>/map` and `api/t/<name>/area?id=<area>`; the
area panel's pin toggle POSTs to `api/t/<name>/pin?id=<area>&on=1|0`, which runs `pin` or `unpin`, and the Scour page's Scour and Fix buttons POST to
`api/t/<name>/bump?id=<area>&queue=delve|fix`, which runs `scour bump` (docs/scour.md "Bumps") and answers once it is written: the page shows the bumped order at once, until the rebuilt listing (which the scour feed announces) shows it too (`bumpOverlay.ts`). The job-log callout
over a running round's lane reads `api/t/<name>/tail?id=<area>` every 3 seconds, which the plugin answers itself from the
area's newest job log (`server/jobTail.ts`), adding `onto logs --tail` for a job it handed to the fleet; the log tab reads `api/t/<name>/log`, the end of the
running round's `night.log`, the same way. `api/t/<name>/saturation` serves `skulkr scour ls --json` with each
ledger summed up (its counts in place of its defects, passes, and fix shelf, which a ledger a live scour holds keeps), and
`api/t/<name>/ledger?id=<ledger>` serves ledgers whole, for the one the Scour page has picked. The listing is kept only
when it parses, and written to its cache file by rename, so a cut-short listing is never served.
`api/t/<name>/events` (`server/feed.ts`) streams server-sent events: `map`, on connecting and after each build that
changed it, and `areas`, the areas whose files a running round wrote. While a page listens, the server looks at the
running rounds' night directories and the state's `runs/` every second (by size and change time: FSEvents reports
nothing of a log its writer holds open), runs `skulkr fetch` to keep the fleet's listings fresh so no build waits on
the fleet, lifts macOS's background policy off each CLI child it starts, builds the map after a change, one build at a time and at least 2 seconds
apart, and every 15 seconds besides. The page asks for the map only while the stream is down; the defects list asks
again when its area is touched.
The menu under the map colors it by defects left (the default), defects left per 10 files, fixed, found, the queue's
order, open findings, lines changed since a pass, rounds since a pass, rounds read, or files; each has its own ramp in
the prefs (the defects-left ramp also colors the charts). The default is `project`, the ramp of the repository shown, built from the `background` and `accent` in its `.hued` (thermal with none): it takes their hues and sets its own lightness, dark to light (`projectStopsOf`). The ramps, the inversion, and the color, size, and height choices are kept in this browser for each repository apart (`repoStorage.ts`); the other prefs are shared. Under the map, the jobs feed, the queue's head and the pinned
areas (tabs), and the running round's `night.log`, raw, beside the issues (what the gate fails, failed steps, left-out
branches, open findings; tabs) sit side by side, their seams dragged to resize them. A reload starts from the tenant list and map this browser read last.
The Questions page (`#weasel/questions/<area>/<id>`, `src/questions/`) lists every scour defect waiting on a person, served as
`scour ls --json`'s `questions`, beside the picked one whole and its area's files. Its Rule POSTs to
`api/t/<name>/rule?area=<a>&id=D1[&id=…]&ruling=fix|dismiss|filed|fixed&why=<text>[&in=<where>]`, which runs `scour rule` and
answers once it has committed, the page hiding the ruled rows until the rebuilt listing drops them; Send to triage POSTs the
triage queue's cut plus the area to `api/t/<name>/run?queue=triage`. Arrows move, `f`, `d`, `l` and `x` pick a ruling,
⌘↩ rules, and ⌘- or ⇧-click picks several of one area. `QuestionsPanel` takes its data and selection as props, so a modal
can host it. The Scour page's open-questions stat links there.

The title's menu switches tenants; the URL hash names the one shown. The Scour page opens by default
(`#weasel/scour`, or a hash naming no page), and the switch beside the title moves between it and the audit map
(`#weasel/audits`). The Scour page shows every saturation ledger, sortable, beside the audit map and the picked one's distinct
defects, the area in the hash after it (`#weasel/scour/core.animation`). **Select unscoured**, beside the area filter, picks every area no pass has read, or those the filter matches. Clicking a group's title band on the map picks the group (`#weasel/scour/package:ui`): its panel lists the areas in it and has Scour and Fix, which bump every one of them that can go, and Ignore, which sets the group's prefix to tier `off` where that prefix covers them all, else each area (`groupPick.ts`). The page has one selection of areas, its pick (`areaSelection.tsx`): Cmd-clicking a cell or group band on the map, a queue, ledger or History row, a run's card, or a Landing row adds or removes it, Shift takes a range in the queues and the ledger list, every panel marks what is selected, and the panel below lists several as a group. On a Mac a Ctrl-click is a right-click, and toggles nothing.

**The menu.** A right-click on the map, or on a row, card or name standing for areas, opens a menu (`useAreaMenu.tsx`, its rules in
`areaMenu.ts`). On the map it leads with Select all unscoured, Select all, and Clear selection. On areas it has Scour next and Fix next (bumps, as the panel's buttons
make), Run scours now (adds them above the delve queue's cut and starts its drain, so it spends money), Priority (each level with its icon, a ✓ after the one they have), and Ignore. Inside the
selection it acts on all of it; outside, it picks what was clicked first. An action takes the areas it can, saying `12 of 14`, or is off and
says why. A row or card standing for several areas carries them with `areasMark`; a single name needs nothing, as `AreaName` marks itself. Fields, links, and
selected text keep the browser's own menu.

An area's name wears its priority's icon before it (`PriorityMark`), but in a table with a priority column; so do the names on the Questions and Dredge pages. Hovering an area's name anywhere on the page, or a row of the ledger list, draws a big arrow from the name to its cell on the map, or to a group's frame for a branch row (`pointAt.tsx`, `audits/MapArrow.tsx`), the area it points at glowing in the arrow's color, which the prefs' Map colors tab sets. Above them, each ledger a live scour process holds shows what it does, for how long,
its occasions against its `--max`, how long its passes take (the median gap between them landing this delve, what the area has cost in its tooltip) and what the next defect should (README "The price of the next defect"), each job it has out with its newest log line, and the end of its `scour.log`, newest line first, each led by how long since the line before (how long that pass took), and the
map breathes its area toward its pill's color and glows it in that color (`does.module.css`, one definition both read). A box not updated in over 30 minutes goes after the rest, the longest quiet last (`staleLast`). A fix run that has reached its landing gets no box there: the Landing panel lists it, and clicking its batch's head there opens the run's box as a callout. Each such box, and a
picked ledger's panel, charts its passes: one stack of tiles per pass, a tile per defect that pass reported, colored by
whether it was new and seen again since, new and seen by no other pass, or seen before; the panel's, once the area has a fix plan, by its defect's fix status, as its table's swatches and the hover callout are, dimmed where an earlier pass had found it. Unless "Fold resolved and pre-fix passes" is unchecked, each run of passes from before the area's last landed fix (a fix run's, or a spot or hand fix's), or whose every finding is resolved, stands as one folded column a click unfolds. The picked ledger's Passes button opens a table of its passes: what each found and cost, and the estimates, spend and next defect's price as they stood after it. The page asks every 5 seconds while one runs, else every 30. Its map shades areas by what their scour ledgers say (the
chance the next review finds a new defect, defects not found yet, open, found, the estimated total, reviews, spend),
kept apart from the audit map's choice, and draws only the queue numbers, pins, area icons and live cells (breathing toward, and glowing in, their run's pill color) over
them, none of the audit history's marks; picking an area on the map or in the list picks it in both. A slider above the treemap shows it as it stood
after an earlier round, shaded only by what was left then (settling, changes and live runs are known only of now);
the hash carries the round after an `@` (`#weasel@41/audits`), so the view survives a reload and can be shared. Maps without
`lastByRound`, the demo's among them, show no slider. Reaching a round whose record recut the partition (the map's
`recuts`) flashes a lime outline, fading, on the areas it made or split; the prefs' "Flash recut areas" turns it off.

The prefs' Agents tab (`audits/AgentsTab.tsx`, over `useAgentsTable.ts`) keeps nothing in this browser: it reads and sets
the agents table at `api/agents`, and a repository's own rows over it at `api/t/<name>/agents`, `?unset=<stage,…>` clearing
rows at either (README "Agents" in the repository root). The Stop gates tab (`audits/GatesTab.tsx`, over
`useGatesTable.ts`) does the same with the gates table, at `api/gates` and `api/t/<name>/gates`.

```sh
npm install
npm run dev   # http://localhost:5214, and the LAN address: every tenant in ~/.config/skulkr/tenants.json
npm run serve # the same page built: one bundle, so it loads in a fraction of the time; for watching rounds
```

With no tenant registered it reads the one project the CLI finds: `SKULKR_CONFIG` names its config and `SKULKR_ROOT`
its root; with neither, `.skulkr/config.mjs` or `skulkr.config.mjs` in the directory the server starts in. Under emilia: `emilia up dev` from this directory.

On a loaded machine a local browser may stall on this page. Run playwright on another Mac instead, through a reverse tunnel:
`ssh -R 5214:localhost:5214 studio.local`, then open `http://localhost:5214/` there.

An area's Files panel lists its files as a tree, and a defect's Where cell names files at lines; clicking either opens
the file in the editor on the server's machine: VS Code by default, at the line, or the command `SKULKR_EDITOR` names
(`code -g`), with `<path>:<line>` after it.

## weasel

The map zooms and pans while the hand button in the header is on (F3, or the **Zoom and pan** pref): drag or scroll to pan,
⌘-scroll or pinch to zoom, up to 12 times, and click to pick as ever. **whole map**, in its corner while it is zoomed, puts it
back, as turning the mode off does (Mike, 2026-12-24). Names, marks, and pass dots keep their size on screen while the cells
grow, laid out again every quarter octave of zoom (`fittedZoomOf`), so a cell too small for its name gains it (Mike, 2026-12-25).

The page is built on weasel (`@weasel-js/*`), pinned to 2.0.0 from npm. The map's loupe (F2, or the loupe button in
the header) is `@weasel-js/hud`'s round lens, over the map's canvas; the round lens is unreleased (weasel 7d11e12034), so
it needs the alpo link below until a release carries it. So do the hover cards on the Scour page's charts and the
lanes' job logs, which are weasel `Tooltip`s anchored to the pointer by `anchorRect` (weasel 41906fd420, unreleased),
and the running times that count on between snapshots (`@weasel-js/ui`'s `LiveQuantity`, `@weasel-js/quantity`'s
`instant` and `relative`, `@weasel-js/clock`'s readings; weasel 2e6a59c4be, unreleased).
So does the map's selection outline giving way to cells drawn over it (`outline.mask`; weasel 2d9b3912cd, unreleased). So does a hero figure's `%` hanging past its digits (`QuantityText`'s `hang`, `percent`'s `fixed`; weasel cc40cf25b8, unreleased). So does the live delve header's kloc pill, colored by `@weasel-js/quantity`'s `rarityTones` and `toneAt` (weasel 6c931432ae, unreleased).

On a machine with weasel checked out, alpo can serve the checkout over the published packages:

```sh
alpo link weasel --for "<why>"   # serve ~/src/weasel's built dist; alpo unlink weasel goes back to npm
ALPO_WEASEL=<checkout> npm run dev   # another checkout, for one run
```

alpo serves the checkout's **built** `dist`, so that checkout's packages must be built first. Build all of them together (`npm run build` in the checkout), never one package alone: the packages call each
other across their `dist`, and a newer `ui` over an older `text` left the map drawing nothing (2026-11-20). Tests resolve through
the same plugin (`vitest.config.ts` also inlines the checkout's third-party modules, so they share the app's
React). `npm run typecheck` checks against the linked checkout's types while a link is active.

`vite-plugin-wake` is an optional dependency from a sibling checkout (`../../wake`); without it the page runs as is.

## The demo

`npm run snapshot -- <tenant>` writes what the page reads for one registered tenant as static files in `demo/`
(home paths as `~`), and `npm run build:demo` builds a page that reads them, for `/skulkr/`. The snapshot holds the audit
map alone, so the demo shows the Audits page whatever the hash names.
`.github/workflows/pages.yml` builds and deploys it on every push to `main` that touches `dashboard/`, to
michaelbaker.tech/skulkr/. The committed snapshot is weasel's, mid-round 65 (2026-11-21); refreshing it is the
snapshot command and a commit.
