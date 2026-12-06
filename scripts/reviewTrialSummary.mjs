/**
 * `reviewTrial.mjs`'s summary, computed from its raw passes and, when given, `reviewTrialJudge.mjs`'s records: one line
 * per configuration.
 */
import { readFileSync } from 'node:fs';

export const readRows = (file) => readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
export const mean = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : NaN);
const sd = (xs) => (xs.length > 1 ? Math.sqrt(xs.reduce((s, x) => s + (x - mean(xs)) ** 2, 0) / (xs.length - 1)) : 0);
export const f = (x, w, d) => (Number.isFinite(x) ? x.toFixed(d) : '—').padStart(w);

/** The key a pass's findings are known by in the judge's records. */
export const passKeyOf = (row) => `${row.ledger}|${row.config}|${row.rep}`;

/**
 * The judge's verdicts as each pass met them: `passes` maps a pass key to its unmatched findings' distinct defects by
 * verdict (`real`, `not`, `unsure`, `unjudged`); `real` maps each ledger key to how many distinct new defects were judged
 * real; `calibration` counts verdicts on the ledger's own defects by their known class.
 */
export const judgedOf = (records) => {
  const verdict = new Map();
  const calibration = {};
  for (const r of records.filter((x) => x.kind === 'judge')) {
    for (const item of r.items) {
      const v = r.verdicts?.[item.id] ?? 'unjudged';
      if (item.kind === 'new') verdict.set(`${r.ledger}/${item.ref}`, v);
      else {
        calibration[item.kind] ??= { real: 0, not: 0, unsure: 0, unjudged: 0 };
        calibration[item.kind][v] += 1;
      }
    }
  }
  const passes = new Map();
  const real = new Map();
  for (const fold of records.filter((x) => x.kind === 'fold')) {
    real.set(fold.ledger, fold.groups.filter((g) => verdict.get(`${fold.ledger}/${g.id}`) === 'real').length);
    for (const g of fold.groups) {
      const v = verdict.get(`${fold.ledger}/${g.id}`) ?? 'unjudged';
      for (const pass of new Set(g.members.map((m) => m.pass))) {
        const mine = passes.get(pass) ?? { real: 0, not: 0, unsure: 0, unjudged: 0 };
        mine[v] += 1;
        passes.set(pass, mine);
      }
    }
  }
  return { passes, real, calibration };
};

/** Prints the summary of a run's passes, `judge` the judge's records when it has run. */
export const summarize = (rows, judge) => {
  const j = judge && judgedOf(judge);
  console.log(j
    ? '\nconfig                          passes  key recall  pooled recall  real new  false alarms  unsure   $/pass  min/pass  $/real defect'
    : '\nconfig                          passes done  recall  ±sd   dismissed  unmatched   $/pass  min/pass  $/key defect');
  for (const config of [...new Set(rows.map((r) => r.config))]) {
    const mine = rows.filter((r) => r.config === config);
    const scored = mine.filter((r) => r.score);
    const recalls = scored.map((r) => r.score.keyHit.length / Math.max(1, r.score.keyTotal));
    const reviewUsd = mine.reduce((s, r) => s + r.review.costUsd, 0);
    const perPass = mean(mine.map((r) => r.review.costUsd + (r.match?.costUsd ?? 0)));
    const minutes = mean(mine.map((r) => r.review.minutes + (r.match?.minutes ?? 0)));
    if (!j) {
      const hits = scored.reduce((s, r) => s + r.score.keyHit.length, 0);
      console.log(`${config.padEnd(31)} ${f(mine.length, 6, 0)} ${f(scored.length, 4, 0)} ${f(100 * mean(recalls), 6, 1)}% ${f(100 * sd(recalls), 5, 1)} ${f(mean(scored.map((r) => r.score.dismissedHit.length)), 10, 2)} ${f(mean(scored.map((r) => r.score.unmatched.length)), 10, 2)} ${f(perPass, 8, 3)} ${f(minutes, 9, 1)} ${f(hits ? reviewUsd / hits : NaN, 13, 3)}`);
      continue;
    }
    const of = (r) => j.passes.get(passKeyOf(r)) ?? { real: 0, not: 0, unsure: 0, unjudged: 0 };
    const pooled = scored.map((r) => (r.score.keyHit.length + of(r).real) / Math.max(1, r.score.keyTotal + (j.real.get(r.ledger) ?? 0)));
    const found = scored.reduce((s, r) => s + r.score.keyHit.length + of(r).real, 0);
    console.log(`${config.padEnd(31)} ${f(mine.length, 6, 0)} ${f(100 * mean(recalls), 10, 1)}% ${f(100 * mean(pooled), 13, 1)}% ${f(mean(scored.map((r) => of(r).real)), 9, 2)} ${f(mean(scored.map((r) => r.score.dismissedHit.length + of(r).not)), 13, 2)} ${f(mean(scored.map((r) => of(r).unsure + of(r).unjudged)), 7, 2)} ${f(perPass, 8, 3)} ${f(minutes, 9, 1)} ${f(found ? reviewUsd / found : NaN, 14, 3)}`);
  }
  if (!j) {
    console.log('\nrecall: key defects sighted / in the key, per pass; dismissed and unmatched: per pass; $/key defect: review dollars per key defect found');
    return;
  }
  console.log('\nkey recall: key defects found / in the key. pooled recall: the same with the new defects the judge ruled real added to');
  console.log('the key. real new, false alarms (dismissed sightings and new defects ruled not real), unsure: distinct defects per pass.');
  for (const [cls, c] of Object.entries(j.calibration)) {
    const n = c.real + c.not + c.unsure + c.unjudged;
    console.log(`judge on the ledger's ${cls} defects: ${c.real} real, ${c.not} not, ${c.unsure} unsure${c.unjudged ? `, ${c.unjudged} unjudged` : ''} of ${n}`);
  }
};
