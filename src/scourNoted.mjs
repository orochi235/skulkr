/**
 * Noted defects: those ruled not a defect that a later pass found again all the same (docs/scour.md "Dismissed and
 * found again"). Each carries its ruling's reason under `NOTED`, which the estimates leave out (`saturation.mjs`) and
 * the area's next reviewers are told (`notedSectionOf`). Read from the rulings on every read of a ledger, never stored.
 */
import { statSync } from 'node:fs';
import { join } from 'node:path';
import { NOTED, withInherited } from './saturation.mjs';
import { rulingsFileOf, rulingsOn, rulingsUnder } from './scourRulings.mjs';

const read = new Map();

/** `rulingsUnder` `cfg.root`, read again only when the file changes: every read of a ledger asks. */
const rulingsNow = (cfg) => {
  if (!cfg.root || !cfg.record?.dir) return [];
  const path = join(cfg.root, rulingsFileOf(cfg));
  let stamp;
  try {
    const { mtimeMs, size } = statSync(path);
    stamp = `${mtimeMs}:${size}`;
  } catch { return []; }
  if (read.get(path)?.stamp !== stamp) read.set(path, { stamp, rulings: rulingsUnder(cfg, cfg.root) });
  return read.get(path).rulings;
};

/** `ledger` with each defect dismissed by `rulings` and sighted since, on its own passes or inherited ones, marked
 *  `NOTED` with the ruling's reason, and no other marked. */
export const withNotedBy = (ledger, rulings) => {
  if (!ledger?.defects?.length || (!rulings.length && !ledger.defects.some((d) => d[NOTED]))) return ledger;
  const ruled = rulingsOn(ledger, rulings);
  const all = withInherited(ledger);
  const at = new Map(all.occasions.map((o) => [o.n, o.at]));
  return {
    ...ledger,
    defects: ledger.defects.map((d, i) => {
      const r = ruled[d.id];
      const again = r?.ruling === 'dismiss' && all.defects[i].sightings.some((n) => (at.get(n) ?? '') > r.date);
      if (!again && !d[NOTED]) return d;
      return { ...d, [NOTED]: again ? r.why || 'ruled not a defect' : undefined };
    }),
  };
};

/** `withNotedBy` the rulings under `cfg.root` as they stand now; `ledgerOf` applies it. */
export const withNoted = (cfg, ledger) => (ledger ? withNotedBy(ledger, rulingsNow(cfg)) : ledger);

/** What an area's reviewers are told of its noted defects, to follow the brief; empty with none. */
export const notedSectionOf = (ledger) => {
  const noted = ledger.defects.filter((d) => d[NOTED]);
  if (!noted.length) return '';
  return [
    '', '', '## Ruled not a defect', '',
    'Earlier reviews of this area reported each of these more than once, and each was ruled not a defect, for the reason',
    'given. Report one only if its reason is wrong for the code in front of you, and say in the scenario what makes it',
    'wrong. Any other defect in the same code is still a finding.', '',
    ...noted.map((d) => `- ${d.claim} (\`${d.where}\`). Ruled: ${d[NOTED].replace(/\s+/g, ' ')}`),
  ].join('\n');
};
