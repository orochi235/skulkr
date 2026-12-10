#!/usr/bin/env node
/**
 * The Scour page's old per-area counts beside the new served tally, for every whole-area ledger, read only.
 *
 *   cd ~/src/weasel && node <skulkr>/scripts/compare-tallies.mjs [--config <file>] [--root <dir>]
 *
 * Old: the page's `heroCountsOf` (dashboard/src/saturation/fixStatus.ts) over the area as `scour ls --json` serves it,
 * and, for an area no live fix run holds, the fix queue's `open` as `fixWorkOf` planned it. New: `tallyOf` over the
 * served `states`, and the queue's `open` from that tally (open and questions). Prints one line per area whose counts
 * differ for any reason but an unlanded fix, which the old page counted open and the new tally counts `fixed` or
 * `landing`, then a summary line naming the areas that differ only so.
 * It writes nothing: it stops where the record's index is stale (`skulkr q` rebuilds it), and git runs without
 * optional locks.
 */
import { readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gitIn } from '../src/batch.mjs';
import { loadConfig } from '../src/config.mjs';
import { tallyOf } from '../src/defectState.mjs';
import { carriedLandingsOf, fixLandingsOf } from '../src/fixSpend.mjs';
import { liveScourOf } from '../src/delveLive.mjs';
import { ledgerOf } from '../src/ledger.mjs';
import { indexPathOf, stampOf } from '../src/recordIndex.mjs';
import { createServedLookup, registeredIn, registryLinesOf } from '../src/saturationList.mjs';
import { fixRunsIn, fixShelfOf, registryLinesIn, withRegistryFixes } from '../src/scourFixStatus.mjs';
import { fixWorkOf } from '../src/scourFixQueue.mjs';
import { scourStateDirOf } from '../src/scourPaths.mjs';
import { rulingsOn, rulingsUnder } from '../src/scourRulings.mjs';
import { defectStatesOf as pageStatesOf, stateCountsOf } from '../dashboard/src/saturation/fixStatus.ts';

const here = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
if (argv.includes('--help') || argv.includes('-h')) {
  console.log('usage: node scripts/compare-tallies.mjs [--config <file>] [--root <dir>]   (root: the project, by default the current directory)');
  process.exit(0);
}
const VALUED = ['--config', '--root'];
const bare = VALUED.find((flag) => argv.includes(flag) && (argv[argv.indexOf(flag) + 1] ?? '--').startsWith('--'));
if (bare) {
  console.error(`compare-tallies: ${bare} needs a value; usage: node scripts/compare-tallies.mjs [--config <file>] [--root <dir>]`);
  process.exit(2);
}
const unknown = argv.filter((a, i) => !VALUED.includes(a) && !VALUED.includes(argv[i - 1]));
if (unknown.length) {
  console.error(`compare-tallies: unknown argument ${unknown[0]}`);
  process.exit(2);
}
const configAt = argv.includes('--config') ? argv[argv.indexOf('--config') + 1] : join(here, '..', 'examples', 'weasel.config.mjs');

// `git status` refreshes the index file unless told not to.
process.env.GIT_OPTIONAL_LOCKS = '0';
const root = argv.includes('--root') ? resolve(argv[argv.indexOf('--root') + 1]) : process.cwd();
const cfg = await loadConfig({ root, config: resolve(configAt) });
const git = gitIn(root);

const stale = (() => {
  try {
    const db = new DatabaseSync(indexPathOf(cfg, root), { readOnly: true });
    try { return db.prepare('select value from meta where key = ?').get('stamp')?.value !== stampOf(cfg, git); } finally { db.close(); }
  } catch { return true; }
})();
if (stale) {
  console.error(`compare-tallies: the record's index at ${indexPathOf(cfg, root)} is stale or missing, and rebuilding it is a write; run \`skulkr q\` first`);
  process.exit(1);
}

const registered = registeredIn(cfg, root);
const rulings = rulingsUnder(cfg, root);
const runs = fixRunsIn(cfg);
const served = createServedLookup(cfg, root, runs);

/** The old page's counts for whole-area ledger `id`, from the list entry `ledgerListOf` builds for it. */
const pageCountsOf = (id, ledger) => {
  const lines = registryLinesOf(ledger, registered);
  const defects = ledger.defects.map((d) => ({ id: d.id, registry: lines.get(d.id) ?? null }));
  const running = liveScourOf(cfg, id);
  const shelf = fixShelfOf(cfg, ledger, runs, undefined, registryLinesIn(defects), running?.batches, rulingsOn(ledger, rulings));
  const entry = { defects, fix: withRegistryFixes(shelf, defects), fixLandings: fixLandingsOf(runs, id, ledger.occasions), carriedLandings: carriedLandingsOf(runs, shelf?.statuses) };
  return { counts: stateCountsOf(pageStatesOf(entry), ledger.defects.map((d) => d.id)), lines, fixing: running?.does === 'fix' };
};

const ids = readdirSync(scourStateDirOf(cfg)).sort().filter((id) => ledgerOf(cfg, id)?.area === id);
const tty = process.stderr.isTTY;
const rows = [];
const unlanded = [];
let queueChanged = 0;
for (const [k, id] of ids.entries()) {
  if (tty) process.stderr.write(`\r${k + 1}/${ids.length} ${id}`.padEnd(80));
  const ledger = ledgerOf(cfg, id);
  const { counts: old, lines, fixing } = pageCountsOf(id, ledger);
  const states = served(id).states;
  const t = tallyOf(Object.values(states));
  // A live fix run's queue row shows `areaOpen`, which this change leaves alone; only a queued row's `open` moves.
  const work = fixing ? null : fixWorkOf(cfg, id, runs, lines, rulings);
  const queueOld = work?.open ?? null;
  const queueNew = work ? t.open + t.question : null;
  const total = Object.keys(states).length;
  const why = [
    old.fixed !== t.closed && `closed ${old.fixed}→${t.closed}`,
    old.merging !== t.fixed + t.landing && `merging ${old.merging}→${t.fixed + t.landing}`,
    old.fixing !== t.fixing && `fixing ${old.fixing}→${t.fixing}`,
    old.questions !== t.question && `questions ${old.questions}→${t.question}`,
    total !== ledger.defects.length && `states ${total} for ${ledger.defects.length} defects`,
    queueOld !== queueNew && `queue open ${queueOld}→${queueNew}`,
  ].filter(Boolean);
  if (queueOld !== queueNew) queueChanged++;
  if (why.length) rows.push({ id, old, t, why });
  else if (old.merging) unlanded.push(`${id} (${old.merging})`);
}
if (tty) process.stderr.write(`\r${''.padEnd(80)}\r`);

const width = Math.max(4, ...rows.map((r) => r.id.length));
const n = (x) => String(x).padStart(3);
for (const r of rows) {
  const { old, t } = r;
  console.log(`${r.id.padEnd(width)}  old open ${n(old.open)} closed ${n(old.fixed)} merging ${n(old.merging)} asked ${n(old.questions)}  new open ${n(t.open)} closed ${n(t.closed)} fixed ${n(t.fixed)} landing ${n(t.landing)} question ${n(t.question)}  ${r.why.join('; ')}`);
}
console.log(`${ids.length} areas: ${rows.length} differ beyond unlanded fixes, ${unlanded.length} differ only by unlanded fixes (old open, new fixed or landing)${unlanded.length && unlanded.length <= 10 ? `: ${unlanded.join(', ')}` : ''}, ${queueChanged} queue open counts change`);
