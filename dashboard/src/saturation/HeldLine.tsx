import { holdOf, resetTimeOf, useQuota, type QuotaHold } from '../quota';
import type { ScourLive } from './saturation.types';
import s from './HeldLine.module.css';

/** What a live holder does, for those that run model jobs (`JOB_ROLES` in `src/account.mjs`). */
const RUNS_MODELS: ReadonlySet<string | null> = new Set(['delve', 'fold', 'fix', 'triage']);

const WORDS: Readonly<Record<QuotaHold['kind'], string>> = { fiveHour: '5-hour limit', weekly: 'weekly limit', overage: 'in usage overage' };

/** Which of its account's limits a live run waits on, on its card: a run with no badge is on the default account. Nothing
 *  for a guided run, which is not held, or a landing, whose steps are mostly no model's. */
export function HeldLine({ run }: { run: Pick<ScourLive, 'does' | 'account' | 'guided' | 'landing'> }) {
  const accounts = useQuota();
  if (!RUNS_MODELS.has(run.does) || run.guided || run.landing) return null;
  const label = run.account ?? 'CLAUDE';
  const account = accounts?.find((a) => a.label === label);
  const hold = account && holdOf(account);
  if (!hold) return null;
  return <p className={s.held} title="Its jobs already running finish; it starts no more until then.">held: {label} {WORDS[hold.kind]}, {hold.until === null ? 'until resumed' : `resumes ${resetTimeOf(hold.until)}`}</p>;
}
