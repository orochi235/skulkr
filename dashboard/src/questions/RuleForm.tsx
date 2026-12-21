import { useEffect, useRef, useState } from 'react';
import s from './Questions.module.css';

/** What `skulkr scour rule` records. */
export type Ruling = 'fix' | 'dismiss' | 'filed' | 'fixed';

const RULINGS: readonly { value: Ruling; label: string; key: string; title: string }[] = [
  { value: 'fix', label: 'Fix', key: 'f', title: 'Back to a fixer, the reason its direction' },
  { value: 'dismiss', label: 'Dismiss', key: 'd', title: 'Not a defect' },
  { value: 'filed', label: 'Filed', key: 'l', title: 'Out of the pipeline, tracked elsewhere' },
  { value: 'fixed', label: 'Fixed', key: 'x', title: 'Already fixed outside a fix run' },
];

/** Each ruling by the key that picks it in the list. */
export const RULING_KEYS: Readonly<Record<string, Ruling>> = Object.fromEntries(RULINGS.map((r) => [r.key, r.value]));

/**
 * A ruling, its reason, and for `filed` and `fixed` where; `onRule` records it, throwing why it failed, which shows with
 * what was typed kept. `pick` is a ruling a key chose in the list: it is taken and the reason focused.
 */
export function RuleForm({ onRule, pick }: { onRule: (ruling: Ruling, why: string, where: string | null) => Promise<void>; pick: { ruling: Ruling; at: number } | null }) {
  const [ruling, setRuling] = useState<Ruling | null>(null);
  const [why, setWhy] = useState('');
  const [where, setWhere] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const reason = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!pick) return;
    setRuling(pick.ruling);
    reason.current?.focus();
  }, [pick]);
  const needsWhere = ruling === 'filed' || ruling === 'fixed';
  const ready = ruling !== null && why.trim() !== '' && (!needsWhere || where.trim() !== '') && !busy;
  const submit = async () => {
    if (!ready) return;
    setBusy(true);
    setFailed(null);
    try {
      await onRule(ruling, why.trim(), needsWhere ? where.trim() : null);
    } catch (e) {
      setFailed((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <form className={s.form} onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <div role="radiogroup" aria-label="Ruling" className={s.rulings}>
        {RULINGS.map((r) => (
          <label key={r.value} className={`${s.ruling} ${ruling === r.value ? s.on : ''}`} title={`${r.title} (${r.key})`}>
            <input type="radio" name="ruling" value={r.value} aria-label={r.label} aria-keyshortcuts={r.key} checked={ruling === r.value} onChange={() => setRuling(r.value)} />
            {r.label}
          </label>
        ))}
      </div>
      <textarea
        ref={reason} aria-label="Reason" className={s.reason} rows={3} placeholder={ruling === 'fix' ? 'The direction for the fixer' : 'Why'} value={why}
        onChange={(e) => setWhy(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void submit(); } }}
      />
      {needsWhere && (
        <input
          type="text" aria-label={ruling === 'filed' ? 'Filed in' : 'Fixed in'} className={s.where} value={where} onChange={(e) => setWhere(e.target.value)}
          placeholder={ruling === 'filed' ? 'Where it is tracked: docs/TODO.md, an issue' : 'The commit, or where it was fixed'}
        />
      )}
      <div className={s.actions}>
        <button type="submit" className={s.primary} disabled={!ready} aria-keyshortcuts="Meta+Enter">Rule</button>
        {failed && <p role="alert" className={s.failed}>{failed}</p>}
      </div>
    </form>
  );
}
