import { Focusable, Tooltip, TooltipTrigger } from '@weasel-js/ui/components/Tooltip';
import { usd } from './format';
import type { ListedLedger } from './saturation.types';
import s from './SpendTally.module.css';

/** What scour cost: finding (each ledger's delves), fixing (its fix runs' fixers and repairs), triage (`triage`, the
 *  triage jobs', which no ledger carries), and the three summed. */
export const spendOf = (ledgers: readonly ListedLedger[], triage = 0) => {
  const finding = ledgers.reduce((n, l) => n + l.costUsd, 0);
  const fixing = ledgers.reduce((n, l) => n + (l.cost?.fixUsd ?? 0), 0);
  return { finding, fixing, triage, total: finding + fixing + triage };
};

/** The header's spend: the total, with a callout on hover or focus breaking it into finding, triage, and fixing. */
export function SpendTally({ ledgers, triage = 0 }: { ledgers: readonly ListedLedger[]; triage?: number }) {
  const spend = spendOf(ledgers, triage);
  return (
    <TooltipTrigger>
      <Focusable><span className={s.total} role="button" tabIndex={0}>{usd(spend.total)}</span></Focusable>
      <Tooltip placement="bottom">
        <table className={s.breakdown}>
          <tbody>
            <tr><th scope="row">finding</th><td>{usd(spend.finding)}</td></tr>
            <tr><th scope="row">triage</th><td>{usd(spend.triage)}</td></tr>
            <tr><th scope="row">fixing</th><td>{usd(spend.fixing)}</td></tr>
            <tr className={s.sum}><th scope="row">total</th><td>{usd(spend.total)}</td></tr>
          </tbody>
        </table>
      </Tooltip>
    </TooltipTrigger>
  );
}
