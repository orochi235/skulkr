/** `fixTrial.mjs`'s summary, computed from its raw records: one line per configuration. */
import { f, mean } from './reviewTrialSummary.mjs';

const pct = (xs) => (xs.length ? (100 * xs.filter(Boolean).length) / xs.length : NaN);

/** Prints the summary of a fix trial's records (`kind` `case` and `pass`). */
export const summarizeFixes = (records) => {
  const passes = records.filter((r) => r.kind === 'pass');
  console.log('\nconfig                          passes  claimed  verify  hidden (of)  judged fixed  partial  off-scope  fixer $  min/pass  $/judged fix');
  for (const config of [...new Set(passes.map((r) => r.config))]) {
    const mine = passes.filter((r) => r.config === config);
    const hidden = mine.filter((r) => r.hidden?.resolved !== undefined && r.hidden.resolved !== null);
    const judged = mine.filter((r) => r.judge?.fix);
    const usd = mine.reduce((s, r) => s + r.fixer.costUsd, 0);
    const fixes = judged.filter((r) => r.judge.fix === 'fixed').length;
    console.log(`${config.padEnd(31)} ${f(mine.length, 6, 0)} ${f(pct(mine.map((r) => r.fixer.verdict === 'fixed')), 7, 0)}% ${f(pct(mine.filter((r) => r.fixer.verify).map((r) => r.fixer.verify.ok)), 6, 0)}% ${f(pct(hidden.map((r) => r.hidden.resolved)), 6, 0)}% (${f(hidden.length, 2, 0)}) ${f(pct(judged.map((r) => r.judge.fix === 'fixed')), 12, 0)}% ${f(pct(judged.map((r) => r.judge.fix === 'partial')), 7, 0)}% ${f(pct(judged.map((r) => r.judge.scope !== 'clean')), 9, 0)}% ${f(mean(mine.map((r) => r.fixer.costUsd)), 8, 3)} ${f(mean(mine.map((r) => r.fixer.minutes)), 9, 1)} ${f(fixes ? usd / fixes : NaN, 13, 3)}`);
  }
  console.log('\nclaimed: the fixer said fixed. verify: its verify passed, of passes that committed. hidden: the reference fix\'s');
  console.log('tests that fail without it pass on the candidate, of passes on cases that have such tests. judged: the judge\'s');
  console.log('ruling; off-scope: changes beyond the defect (extra or harmful). fixer $: per pass, the judge\'s not counted.');
  console.log('$/judged fix: fixer dollars per judged fix.');
  const cases = new Map(records.filter((r) => r.kind === 'case').map((r) => [r.key, r]));
  for (const c of cases.values()) console.log(`case ${c.key}: hidden tests ${c.tests.length}, failing without the fix ${c.f2p.length}${c.why ? ` (${c.why})` : ''}`);
};
