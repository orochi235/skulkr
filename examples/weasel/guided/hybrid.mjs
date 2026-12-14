#!/usr/bin/env node
// hybrid.mjs [--open] [--plan N]: picks weasel's next hybrid drive, a guided group of up to 10 related small areas
// pooled to about 16 open defects, from the fix queue, skipping areas a guided run holds. Prints its areas on one line;
// --open opens it with group.sh and writes its brief; --plan N prints the next N groups without opening any; --floor N
// takes a group of as few as N open defects (default 12) once the queue holds only scattered small areas.
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { HYBRID, hybridPoolOf, nextHybridGroupOf } from '../../../src/scourHybrid.mjs';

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
const FLOOR = floorAt >= 0 ? Number(args[floorAt + 1]) : HYBRID.floor;
if (!(FLOOR > 0)) { console.error('hybrid.mjs: --floor takes a positive number'); process.exit(2); }

const skulkr = (...a) => execFileSync('node', [S, ...a, '--tenant', 'weasel'], { cwd: WEASEL, encoding: 'utf8' });
const held = new Set(JSON.parse(skulkr('scour', 'drive', 'ls', '--json')).runs.flatMap((r) => [r.area, ...(r.with ?? [])]));
const rows = skulkr('scour', 'queue', 'ls').split('\n')
  .map((l) => l.match(/^(\S+)\s+(\d+)\s+(\d+)/)).filter(Boolean)
  .map(([, area, open, batches]) => ({ area, open: Number(open), batches: Number(batches) }));
const areas = hybridPoolOf(rows, held);
const nextGroup = (pool) => nextHybridGroupOf(pool, { floor: FLOOR });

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
