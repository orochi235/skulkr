#!/usr/bin/env node
// hybrid.mjs [--open] [--plan N]: picks weasel's next hybrid drive, a guided group of up to 10 related small areas
// pooled to about 16 open defects, from the fix queue, skipping areas a guided run holds. Prints its areas on one line;
// --open opens it with group.sh and writes its brief; --plan N prints the next N groups without opening any; --floor N
// takes a group of as few as N open defects (default 12) once the queue holds only scattered small areas.
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const TARGET = 16, MAX_AREAS = 10, BIG = 13;
const S = '/Users/mike/src/skulkr/bin/skulkr.mjs', WEASEL = '/Users/mike/src/weasel';
const args = process.argv.slice(2);
if (args.includes('-h') || args.includes('--help')) {
  console.log('usage: hybrid.mjs [--open] [--plan N] [--floor N]   pick (and with --open, open) weasel\'s next hybrid drive');
  process.exit(0);
}
const bad = args.find((a, i) => a.startsWith('-') && !['--open', '--plan', '--floor'].includes(a) && !['--plan', '--floor'].includes(args[i - 1]));
if (bad) { console.error(`hybrid.mjs: unknown flag ${bad}`); process.exit(2); }
const planAt = args.indexOf('--plan');
const plan = planAt >= 0 ? Number(args[planAt + 1]) : 0;
const floorAt = args.indexOf('--floor');
const FLOOR = floorAt >= 0 ? Number(args[floorAt + 1]) : 12;
if (!(FLOOR > 0)) { console.error('hybrid.mjs: --floor takes a positive number'); process.exit(2); }

const skulkr = (...a) => execFileSync('node', [S, ...a, '--tenant', 'weasel'], { cwd: WEASEL, encoding: 'utf8' });
const held = new Set(JSON.parse(skulkr('scour', 'drive', 'ls', '--json')).runs.flatMap((r) => [r.area, ...(r.with ?? [])]));
// Small areas only: one with BIG or more open defects gets a drive of its own.
const areas = skulkr('scour', 'queue', 'ls').split('\n')
  .map((l) => l.match(/^(\S+)\s+(\d+)\s+(\d+)/)).filter(Boolean)
  // `open` counts questions too; an area with no batch holds only questions, nothing a fixer can take.
  .map(([, area, open, batches]) => ({ area, open: Number(open), batches: Number(batches) }))
  .filter((a) => a.open > 0 && a.batches > 0 && a.open < BIG && !held.has(a.area))
  .sort((a, b) => a.area.localeCompare(b.area));

/** An area's family path: its dotted segments, a recut's `_N` suffix dropped. */
const pathOf = (area) => area.split('.').map((s) => s.replace(/_\d+$/, ''));

/** The next group: under the deepest prefix whose small areas sum to FLOOR or more, siblings in name order packed to TARGET. */
const nextGroup = (pool) => {
  const prefixes = new Map();
  for (const a of pool) {
    const p = pathOf(a.area);
    for (let d = 1; d <= p.length; d++) {
      const key = p.slice(0, d).join('.');
      prefixes.set(key, [...(prefixes.get(key) ?? []), a]);
    }
  }
  const fits = [...prefixes].filter(([, ms]) => ms.length > 1 && ms.reduce((s, m) => s + m.open, 0) >= FLOOR)
    .sort(([a], [b]) => b.split('.').length - a.split('.').length || a.localeCompare(b));
  for (const [, members] of fits) {
    const group = [];
    let sum = 0;
    for (const m of members) {
      if (group.length === MAX_AREAS || sum >= TARGET) break;
      if (group.length && sum + m.open > TARGET + 4) continue;
      group.push(m);
      sum += m.open;
    }
    if (group.length > 1 && sum >= FLOOR) return group;
  }
  return null;
};

if (plan) {
  let pool = areas;
  for (let i = 1; i <= plan; i++) {
    const g = nextGroup(pool);
    if (!g) break;
    console.log(`${String(i).padStart(2)}. ${String(g.reduce((s, m) => s + m.open, 0)).padStart(3)}  ${g.map((m) => m.area).join(' ')}`);
    pool = pool.filter((a) => !g.includes(a));
  }
  process.exit(0);
}
const g = nextGroup(areas);
if (!g) { console.error('hybrid.mjs: no family of small areas holds enough open defects'); process.exit(1); }
if (!args.includes('--open')) { console.log(g.map((m) => m.area).join(' ')); process.exit(0); }
execFileSync(join(dirname(fileURLToPath(import.meta.url)), 'group.sh'), g.map((m) => m.area), { stdio: 'inherit' });
