#!/usr/bin/env node
/**
 * Whether this session's landing switches are costing anything, from `<state>/scour/landings.jsonl` (each train
 * leader's landing) and `union-merges.jsonl` (each Markdown conflict merged by union):
 * - `saturate.landPreflight` false: red landings with the preflight skipped. A red one whose gate failed on a check (not
 *   a test) is what the preflight would have caught sooner: revert if those keep coming.
 * - `saturate.boardWhileCombining`: minutes leaders spent held for another landing's combining.
 * - union merges: each one to review for a duplicated or contradictory line (`git log --grep '^Union-merged:'`).
 *
 *   node scripts/landingWatch.mjs --state <scour state dir>
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const USAGE = 'usage: node scripts/landingWatch.mjs --state <scour state dir>\n';
const args = process.argv.slice(2);
if (args.includes('-h') || args.includes('--help')) { process.stdout.write(USAGE); process.exit(0); }
if (args[0] !== '--state' || !args[1] || args.length !== 2) { process.stderr.write(USAGE); process.exit(2); }
const state = args[1];
const rowsOf = (name) => {
  const file = join(state, name);
  return existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
};

const landings = rowsOf('landings.jsonl');
const n = (x, w = 5) => x.toFixed(1).padStart(w);
process.stdout.write(`${landings.length} train landings noted\n\n`);
for (const l of landings) {
  const red = /^red:/.test(l.report ?? '');
  const logDir = red ? /logs in (\S+)/.exec(l.report)?.[1] : null;
  const checkFails = logDir && existsSync(logDir) ? readdirSync(logDir).filter((f) => /\.test-batch\.log$/.test(f)).reduce((k, f) => k + (readFileSync(join(logDir, f), 'utf8').match(/fleet-fail: gate /g) ?? []).length, 0) : 0;
  process.stdout.write(`${l.at.slice(0, 16)}  ${l.area.padEnd(26)} +${String(l.riders.length).padEnd(2)} board ${n(l.boardMin)}  (combining ${n(l.waitedMin.combining, 4)}, lock ${n(l.waitedMin.lock, 4)}, soon ${n(l.waitedMin.soon, 4)})  land ${n(l.landMin)}  ${l.landPreflight ? 'preflight' : 'no preflight'}  ${red ? `RED${checkFails ? ` on ${checkFails} checks` : ''}` : 'landed'}\n`);
}
const off = landings.filter((l) => !l.landPreflight);
const sum = (xs) => xs.reduce((a, b) => a + b, 0);
process.stdout.write(`\npreflight skipped: ${off.length} landings, ${off.filter((l) => /^red:/.test(l.report ?? '')).length} red; median land ${off.length ? n([...off.map((l) => l.landMin)].sort((a, b) => a - b)[Math.floor(off.length / 2)], 0) : '-'} min\n`);
process.stdout.write(`with preflight:    ${landings.length - off.length} landings; median land ${landings.length - off.length ? n(landings.filter((l) => l.landPreflight).map((l) => l.landMin).sort((a, b) => a - b)[Math.floor((landings.length - off.length) / 2)], 0) : '-'} min\n`);
process.stdout.write(`combining hold:    ${n(sum(landings.map((l) => l.waitedMin.combining)), 0)} min over ${landings.filter((l) => l.waitedMin.combining > 0).length} landings\n`);
const unions = rowsOf('union-merges.jsonl');
process.stdout.write(`union merges:      ${unions.length} to review${unions.length ? `: ${unions.map((u) => `${u.branch} (${u.paths.join(', ')})`).join('; ')}` : ''}\n`);
