import { useState } from 'react';
import { Button as Press, DialogTrigger } from 'react-aria-components';
import { Button } from '@weasel-js/ui/components/Button';
import { Icon } from '@weasel-js/ui/components/Icon';
import { Popover, PopoverDialog } from '@weasel-js/ui/components/Popover';
import { icon } from '@dash/icons.gen';
import { holdOf, resetTimeOf, resumeQuota, useQuota, type QuotaAccount, type QuotaHold, type QuotaWindow } from './quota';
import s from './QuotaBar.module.css';

const percent = (w: QuotaWindow) => `${Math.floor(w.used)}%`;
const weeklyLevel = (used: number) => (used >= 90 ? s.full : used >= 75 ? s.higher : used >= 50 ? s.high : s.ok);
const fiveHourLevel = (used: number) => (used >= 90 ? s.full : used >= 70 ? s.high : s.dim);

/** An account's percentages as the status line writes them, `[5-hour | weekly]`, a missing one left out with its separator. */
function Percents({ account: { fiveHour, weekly } }: { account: QuotaAccount }) {
  if (!fiveHour && !weekly) return null;
  return (
    <span>
      [{fiveHour && <span className={fiveHourLevel(fiveHour.used)}>{percent(fiveHour)}</span>}
      {fiveHour && weekly && ' | '}
      {weekly && <span className={`${s.weekly} ${weeklyLevel(weekly.used)}`}>{percent(weekly)}</span>}]
    </span>
  );
}

const HOLD_WORDS: Readonly<Record<QuotaHold['kind'], string>> = { fiveHour: '5-hour limit', weekly: 'weekly limit', overage: 'in usage overage' };

const heldText = (h: QuotaHold) => `Held: ${HOLD_WORDS[h.kind]}, ${h.until === null ? 'until resumed' : `resumes ${resetTimeOf(h.until)}`}`;

function WindowCell({ name, window: w, level }: { name: string; window: QuotaWindow | null; level: (used: number) => string | undefined }) {
  return <td>{w ? <><span className={level(w.used)}>{percent(w)}</span> <span className={s.dim}>resets {resetTimeOf(w.resetsAt)}</span></> : <span className={s.dim} title={`No ${name} reading`}>–</span>}</td>;
}

/** Every account's limits, when each resets, and what is held, with a button to clear a hold only a person ends. */
function Accounts({ accounts }: { accounts: readonly QuotaAccount[] }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const resume = (label: string) => {
    setBusy(label);
    setFailed(null);
    resumeQuota(label).catch((e: Error) => setFailed(e.message)).finally(() => setBusy(null));
  };
  return (
    <>
      <table className={s.table}>
        <thead><tr><th scope="col">Account</th><th scope="col">5-hour</th><th scope="col">Weekly</th><th scope="col"><span className={s.unseen}>Holds</span></th></tr></thead>
        <tbody>
          {accounts.map((a) => (
            <tr key={a.label}>
              <th scope="row">{a.label}</th>
              {a.at === null && !a.holds.length
                ? <td colSpan={2} className={s.dim}>unknown</td>
                : <><WindowCell name="5-hour" window={a.fiveHour} level={fiveHourLevel} /><WindowCell name="weekly" window={a.weekly} level={weeklyLevel} /></>}
              <td>
                {a.holds.map((h) => <div key={h.kind}>{heldText(h)}</div>)}
                {a.holds.some((h) => h.until === null) && <Button size="sm" disabled={busy !== null} onClick={() => resume(a.label)} aria-label={`Resume ${a.label}`}>Resume</Button>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {failed && <p role="alert" className={s.full}>{failed}</p>}
    </>
  );
}

/** The header's accounts (README "Quota"): each one's 5-hour and weekly percentages, a held one marked; clicking one opens
 *  them all in full. Nothing where none has a reading or a hold. */
export function QuotaBar() {
  const accounts = useQuota();
  const shown = accounts?.filter((a) => a.fiveHour || a.weekly || a.holds.length) ?? [];
  if (!accounts || !shown.length) return null;
  return (
    <div className={s.bar} role="group" aria-label="Account limits">
      {shown.map((a) => {
        const hold = holdOf(a);
        return (
          <DialogTrigger key={a.label}>
            <Press className={s.item!}>
              {hold && <span className={s.held}><Icon name={icon('ui:pause')} size={12} /></span>}
              <span>{a.label}</span>{(a.fiveHour || a.weekly) && ' '}<Percents account={a} />
              {hold && <span className={s.unseen}> held</span>}
            </Press>
            <Popover placement="bottom" offset={6}>
              <PopoverDialog aria-label="Account limits" className={s.panel!}><Accounts accounts={accounts} /></PopoverDialog>
            </Popover>
          </DialogTrigger>
        );
      })}
    </div>
  );
}
