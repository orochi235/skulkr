import { Icon } from '@weasel-js/ui/components/Icon';
import { icon } from '@dash/icons.gen';
import type { FixQueueRow } from './saturation.types';
import s from './ScourQueue.module.css';

/** What a fix queue row says in its figure columns' place while its run is live: its batch's phase, which batch, and
 *  the run's defects worked through across every batch, else that step's count from a service older than that. The batch
 *  is an index, never past the last: a run landing has every batch done. `fixingTextOf` in `src/scourFixQueue.mjs`
 *  formats `queue ls` the same way. */
export const fixingText = (row: FixQueueRow): string => {
  const count = row.defects ?? row.progress;
  const phase = row.phase ?? 'fixing';
  return `${row.spot && phase === 'fixing' ? 'spot-fixing' : phase} ${row.batches ? Math.min(row.done + 1, row.batches) : row.done + 1}/${row.batches ?? '?'}${count ? ` · ${count.done.toLocaleString('en-US')}/${count.of.toLocaleString('en-US')}` : ''}`;
};

const DIGITS = [s.digits1!, s.digits2!, s.digits3!, s.digits4!];

/** The class sizing a list's place column for its widest place number, `count`. */
export const placeClassFor = (count: number): string => DIGITS[Math.min(String(Math.max(count, 1)).length, DIGITS.length) - 1]!;

/** A bumped row's mark: a bolt before its area, for an area put at the queue's head by hand or by a spot fix. */
export function BumpMark() {
  return (
    <span className={s.bumped} title="Bumped to the head of the queue" role="img" aria-label="bumped">
      <Icon name={icon('ui:bolt')} size={11} />
    </span>
  );
}
