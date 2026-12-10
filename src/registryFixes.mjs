/**
 * What scour's fix runs and rulings did to the registry's defects, read from what a landing commits: each fix run's
 * record under `<record.dir>/scour/fix-<N>/record.json`, and the rulings file. README.md, "The defect registry".
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { areasOfRecord, batchesOfRecord } from './fixRun.mjs';
import { batchVerifiedOf, withVerdictsRead } from './scourFixStatus.mjs';
import { rulingsUnder } from './scourRulings.mjs';
import { currentIdFor, formerIdsIn } from './scourIds.mjs';
import { ledgerKeyOf } from './scourCarried.mjs';


/** Every area of every fix run's record committed under `root`, oldest run first: `{ run, started, area, ledgerCommit,
 *  batches }`, each on the id its area has now. */
const fixRecordsUnder = (cfg, root) => {
  const dir = join(root, cfg.record.dir, 'scour');
  if (!existsSync(dir)) return [];
  const former = formerIdsIn(cfg, root);
  return readdirSync(dir).flatMap((name) => {
    const n = Number(/^fix-(\d+)$/.exec(name)?.[1]);
    if (!n) return [];
    try {
      const r = withVerdictsRead(JSON.parse(readFileSync(join(dir, name, 'record.json'), 'utf8')));
      return areasOfRecord(r).map((a) => ({ run: r.run, started: r.started, ledgerCommit: a.ledgerCommit, batches: a.batches, area: Object.hasOwn(former, a.area) ? currentIdFor(former, a.area) : a.area }));
    } catch { return []; }
  }).sort((a, b) => a.run - b.run);
};

/** Each committed fix run's batch tips that passed their verify (commits that landed), and its start, by run: its
 *  records read as they are, with no verdict parsing or renames, since only dates are wanted. */
export const fixRunTipsUnder = (cfg, root) => {
  const dir = join(root, cfg.record.dir, 'scour');
  if (!existsSync(dir)) return new Map();
  return new Map(readdirSync(dir).flatMap((name) => {
    const n = Number(/^fix-(\d+)$/.exec(name)?.[1]);
    if (!n) return [];
    try {
      const r = JSON.parse(readFileSync(join(dir, name, 'record.json'), 'utf8'));
      return [[n, { tips: batchesOfRecord(r).flatMap((b) => (b.verify?.ok && b.verify.tip ? [b.verify.tip] : [])), started: r.started ?? null }]];
    } catch { return []; }
  }));
};

/**
 * The last word on each ledger defect, by `<ledger key>/<defect id>`: the latest fix run's verdict on it, or a ruling
 * made after that run started. A `fixed` from a batch whose verify did not pass is no word at all, since its commits
 * did not land, unless the batch was guided; nor is a guided batch's `not fixed`, which says only that no commit named
 * the defect, not that its fixer declined it; nor is a verdict its line could not be read.
 */
export const fixWordsUnder = (cfg, root) => {
  const words = new Map();
  for (const r of fixRecordsUnder(cfg, root)) {
    if (!r.area || !r.ledgerCommit) continue;
    for (const b of r.batches ?? []) {
      const landed = batchVerifiedOf(b);
      for (const v of b.verdicts ?? []) {
        if (!v.verdict || (v.verdict === 'fixed' && !landed) || (v.verdict === 'not fixed' && b.guided)) continue;
        words.set(`${ledgerKeyOf(r.area, r.ledgerCommit)}/${v.id}`, { at: r.started ?? '', fix: r.run, area: r.area, verdict: v.verdict, sha: v.sha ?? null });
      }
    }
  }
  for (const r of rulingsUnder(cfg, root)) {
    const key = `${ledgerKeyOf(r.area, r.commit)}/${r.id}`;
    if ((words.get(key)?.at ?? '') > r.date) continue;
    words.set(key, { at: r.date, area: r.area, ruling: r.ruling, why: r.why, ...(r.in ? { in: r.in } : {}) });
  }
  return words;
};

/** A fixer's verdict as a registry status. */
export const STATUS = { fixed: 'fixed', 'not a defect': 'dismissed', duplicate: 'duplicate', question: 'question', 'not fixed': 'declined' };
/** A ruling as a registry status: `fix` sends the defect back to a fixer. */
const RULED = { fix: 'open', dismiss: 'dismissed', filed: 'filed', fixed: 'fixed' };

/**
 * `entry` (a registry line) with the last word `words` (`fixWordsUnder`'s) holds on its newest ledger sighting, or on
 * the defects that sighting was carried from: a defect a later ledger found again is not closed by a fix of an earlier
 * one. A defect already recorded fixed keeps
 * that.
 */
export const withFixWord = (entry, words) => {
  if (entry.status === 'fixed') return entry;
  const sighting = entry.sightings.filter((s) => s.ledger).at(-1);
  // A sighting a split or a carry moved here has the word of the defect it was, where it has none of its own.
  const word = sighting && [`${sighting.ledger}/${sighting.defect}`, ...(sighting.carried ?? [])].map((k) => words.get(k)).find(Boolean);
  if (!word) return entry;
  const ruled = word.ruling && { ruling: word.ruling, date: word.at, why: word.why, ...(word.in ? { in: word.in } : {}) };
  const status = ruled ? RULED[word.ruling] : STATUS[word.verdict] ?? 'closed';
  const resolved = ruled ? (word.ruling === 'fix' ? null : ruled) : { fix: word.fix, area: word.area, verdict: word.verdict, sha: word.sha };
  // Rebuilt key by key, so a line keeps its fields' order and a rewrite of the registry diffs only what changed.
  const out = {};
  for (const [k, v] of Object.entries(entry)) {
    if (k === 'resolved') continue;
    out[k] = k === 'status' ? status : v;
    if (k === 'status' && resolved) out.resolved = resolved;
  }
  return out;
};
