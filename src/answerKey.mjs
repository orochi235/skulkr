/**
 * The answer key a review is graded on: which landed scour ledgers are mature enough to grade against, what each of their
 * defects turned out to be, and a matched pass scored against that.
 */
import { landedLedgersUnder } from './scourPaths.mjs';
import { readRegistry } from './registry.mjs';
import { occasionCommitOf } from './scourFixedHere.mjs';
import { rulingsOn, rulingsUnder } from './scourRulings.mjs';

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
 * The ids of `ledger`'s confirmed defects (`classes`, id to class) that a pass over the ledger's own commit first saw,
 * so they are known to exist there: a defect no pass here sighted, or one first seen after the ledger moved to newer
 * code, may not.
 */
export const keyIdsOf = (ledger, classes) => {
  const reviewed = new Map(ledger.occasions.map((o) => [o.n, o.reviewed ?? occasionCommitOf(ledger, o.n)]));
  return ledger.defects.filter((d) => classes.get(d.id) === 'confirmed' && reviewed.get(d.firstOccasion ?? d.sightings?.[0]) === ledger.commit).map((d) => d.id);
};

/**
 * Every landed ledger under `root` as a candidate: `{ key, ledger, defects, keyIds, resolved }`. `defects` maps each
 * ledger defect to its class. `keyIds` is {@link keyIdsOf}'s: the defects to find in the tree a trial freezes, the
 * ledger's own commit.
 */
export const candidatesUnder = (cfg, root) => {
  const status = new Map();
  for (const e of readRegistry(cfg, root)) for (const s of e.sightings) if (s.ledger) status.set(`${s.ledger}/${s.defect}`, e.status);
  const rulings = rulingsUnder(cfg, root);
  return landedLedgersUnder(cfg, root).map(({ area, short, ledger }) => {
    const key = `${area}@${short}`;
    const ruled = rulingsOn(ledger, rulings);
    const defects = new Map(ledger.defects.map((d) => [d.id, classOf(status.get(`${key}/${d.id}`), ruled[d.id]?.ruling)]));
    const keyIds = keyIdsOf(ledger, defects);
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
