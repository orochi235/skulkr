/**
 * `reviewTrial.mjs`'s answer key: which landed scour ledgers are mature enough to grade a review against, what each of
 * their defects turned out to be, and a matched pass scored against that.
 */
import { landedLedgersUnder } from '../src/scourPaths.mjs';
import { readRegistry } from '../src/registry.mjs';
import { rulingsOn, rulingsUnder } from '../src/scourRulings.mjs';

/**
 * A defect's class: `confirmed` (fixed, filed, or ruled `fix`), `dismissed` (ruled or verified not a defect),
 * `duplicate`, or `unresolved` (open, a question, declined, or closed with no verdict).
 */
const classOf = (status, ruling) => {
  if (ruling === 'fix' || status === 'fixed' || status === 'filed') return 'confirmed';
  if (status === 'dismissed' || status === 'duplicate') return status;
  return 'unresolved';
};

/**
 * Every landed ledger under `root` as a candidate: `{ key, ledger, defects, keyIds, resolved }`. `defects` maps each
 * ledger defect to its class. `keyIds` are the confirmed defects first seen by a pass that reviewed the ledger's own
 * commit, the tree a trial freezes: a defect first seen after a spot fix moved the review commit may not exist there.
 */
export const candidatesUnder = (cfg, root) => {
  const status = new Map();
  for (const e of readRegistry(cfg, root)) for (const s of e.sightings) if (s.ledger) status.set(`${s.ledger}/${s.defect}`, e.status);
  const rulings = rulingsUnder(cfg, root);
  return landedLedgersUnder(cfg, root).map(({ area, short, ledger }) => {
    const key = `${area}@${short}`;
    const ruled = rulingsOn(ledger, rulings);
    const reviewedAt = new Map(ledger.occasions.map((o) => [o.n, o.reviewed ?? ledger.commit]));
    const defects = new Map(ledger.defects.map((d) => [d.id, classOf(status.get(`${key}/${d.id}`), ruled[d.id]?.ruling)]));
    const keyIds = ledger.defects.filter((d) => defects.get(d.id) === 'confirmed' && reviewedAt.get(d.firstOccasion ?? d.sightings[0]) === ledger.commit).map((d) => d.id);
    const settled = [...defects.values()].filter((c) => c !== 'unresolved').length;
    return { key, ledger, defects, keyIds, resolved: ledger.defects.length ? settled / ledger.defects.length : 0 };
  });
};

/** Whether `c` is mature enough to grade against: enough passes, mostly resolved, and enough confirmed defects. */
export const isMature = (c, { minPasses, minResolved, minKey }) => c.ledger.occasions.length >= minPasses && c.resolved >= minResolved && c.keyIds.length >= minKey;

/** `count` of `list`, spread evenly through it. */
export const spread = (list, count) => (list.length <= count ? list : Array.from({ length: count }, (_, i) => list[Math.floor(((i + 0.5) * list.length) / count)]));

/**
 * A match (`matchOf`'s) scored against candidate `c`: the distinct ledger defects it sighted by class, the confirmed
 * ones in the key it found, and the new defects it reported (unmatched: real ones nobody recorded, or false alarms,
 * until adjudicated).
 */
export const scoreOf = (c, match) => {
  const sighted = [...new Set(match.sightings.map((s) => s.defect))];
  const by = (cls) => sighted.filter((id) => c.defects.get(id) === cls);
  const key = new Set(c.keyIds);
  return {
    keyTotal: c.keyIds.length,
    keyHit: sighted.filter((id) => key.has(id)),
    confirmedHit: by('confirmed'),
    dismissedHit: by('dismissed'),
    duplicateHit: by('duplicate'),
    unresolvedHit: by('unresolved'),
    unmatched: match.new.map((f) => ({ claim: f.claim, where: f.where, severity: f.severity })),
  };
};
