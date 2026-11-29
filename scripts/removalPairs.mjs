#!/usr/bin/env node
/**
 * The removal test of Chao2 (docs/TODO.md "Account for fixes in the unseen estimate"): for each area delved, fixed, and
 * delved again, the unseen count Chao2 gave before the fix landed against the new defects the delve after it found.
 * Only a set-aside `<area>.<commit>` ledger and the area's fresh one pair across a fix: a ledger stays at its commit, so
 * one that kept delving past its landing kept reading the code from before it, and its row tests Chao2 with nothing removed. Usage: skulkr scour ls --json --tenant weasel > ls.json; node scripts/removalPairs.mjs ls.json [--state <state>/scour]
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chao2 } from '../src/saturation.mjs';

const args = process.argv.slice(2);
if (args.includes('--help') || args.includes('-h') || !args[0]) {
  console.log('usage: node scripts/removalPairs.mjs <scour ls --json output> [--state <state>/scour]');
  process.exit(args[0] ? 0 : 1);
}
const at = args.indexOf('--state');
const dir = at >= 0 ? args[at + 1] : join(process.env.HOME, '.local/state/weasel-skulkr/scour');
const ls = JSON.parse(readFileSync(args[0], 'utf8'));
const ledgerAt = (id) => JSON.parse(readFileSync(join(dir, id, 'ledger.json'), 'utf8'));
/** Bias-corrected Chao2's unseen count, f1(f1 − 1) / 2(f2 + 1), scaled as the classic one is. */
const corrected = (s) => (s.m < 2 ? null : ((s.m - 1) / s.m) * s.Q1 * Math.max(0, s.Q1 - 1) / (2 * (s.Q2 + 1)));

const rows = [];
const live = new Map(ls.ledgers.filter((l) => l.id === l.area).map((l) => [l.area, l]));
for (const l of live.values()) {
  const after = l.fixLandings?.[0]?.after;
  if (!after || !existsSync(join(dir, l.id, 'ledger.json'))) continue;
  const led = ledgerAt(l.id);
  const pre = led.occasions.filter((o) => o.n <= after), post = led.occasions.filter((o) => o.n > after);
  if (!post.length) continue;
  const fresh = led.defects.filter((d) => d.sightings.length && Math.min(...d.sightings) > after);
  rows.push({ id: l.id, how: 'no removal', pre: chao2(pre, led.defects), post: post.length, found: fresh.length, again: led.defects.filter((d) => d.sightings.some((n) => n <= after) && d.sightings.some((n) => n > after)).length, est: post.length >= 2 ? chao2(post, fresh).total : null });
}
for (const old of ls.ledgers.filter((l) => l.id !== l.area && live.has(l.area))) {
  const now = live.get(old.area);
  if (/_\d+$/.test(now.id) || !now.occasions || now.commit === old.commit) continue;
  const before = ledgerAt(old.id), after = ledgerAt(now.id);
  // A fresh ledger can't tell an unfixed old defect from a new one, so `found` is an upper bound here.
  rows.push({ id: now.id, how: 'fresh ledger', pre: chao2(before.occasions, before.defects), post: after.occasions.length, found: after.defects.length, again: null, est: chao2(after.occasions, after.defects).total ?? null });
}

const f = (n, w) => (n === null || n === undefined ? '–' : n.toFixed(1)).padStart(w);
console.log(`${'area'.padEnd(24)} ${'pairing'.padEnd(12)} passes  unseen  corrected  passes after  new found  its estimate  seen again`);
for (const r of rows) {
  console.log([r.id.padEnd(24), r.how.padEnd(12), String(r.pre.m).padStart(6), f(r.pre.f0, 7), f(corrected(r.pre), 10), String(r.post).padStart(13), String(r.found).padStart(10), f(r.est, 13), String(r.again ?? '–').padStart(11)].join(' '));
}
