import { Focusable, Tooltip, TooltipTrigger } from '@weasel-js/ui/components/Tooltip';
import { usd } from './format';
import type { SaturationLedger } from './saturation.types';
import s from './SpendTally.module.css';

/** What every ledger cost: finding (its delves) and fixing (its fix runs' fixers and repairs), and the two summed. */
export const spendOf = (ledgers: readonly SaturationLedger[]) => {
  const finding = ledgers.reduce((n, l) => n + l.costUsd, 0);
  const fixing = ledgers.reduce((n, l) => n + (l.fixSpend?.usd ?? 0), 0);
  return { finding, fixing, total: finding + fixing };
};

/** The header's spend: the total, with a callout on hover or focus breaking it into finding and fixing. */
export function SpendTally({ ledgers }: { ledgers: readonly SaturationLedger[] }) {
  const spend = spendOf(ledgers);
  return (
    <TooltipTrigger>
      <Focusable><span className={s.total} role="button" tabIndex={0}>{usd(spend.total)}</span></Focusable>
      <Tooltip placement="bottom">
        <table className={s.breakdown}>
          <tbody>
            <tr><th scope="row">finding</th><td>{usd(spend.finding)}</td></tr>
            <tr><th scope="row">fixing</th><td>{usd(spend.fixing)}</td></tr>
            <tr className={s.sum}><th scope="row">total</th><td>{usd(spend.total)}</td></tr>
          </tbody>
        </table>
      </Tooltip>
    </TooltipTrigger>
  );
}
