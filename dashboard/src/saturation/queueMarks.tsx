import { Icon } from '@weasel-js/ui/components/Icon';
import { icon } from '@dash/icons.gen';
import type { FixQueueRow, ListedLedger } from './saturation.types';
import { SpotGlyph } from './SpotGlyph';
import s from './ScourQueue.module.css';

/** A live fix queue row's cells, for the columns a queued row fills (`fixingTextOf` in `src/scourFixQueue.mjs` formats
 *  `queue ls` from the same fields): `step`, its batch's phase after the area, with that step's count where the run
 *  reports no defects (a service older than that); `batch`, the batch under way as an index, never past the last, since
 *  a run landing has every batch done; and `defects`, the run's defects worked through across every batch. */
export const fixingCellsOf = (row: FixQueueRow): { step: string; batch: string; defects: string | null } => {
  const phase = row.phase ?? 'fixing';
  const count = (c: { done: number; of: number }) => `${c.done.toLocaleString('en-US')}/${c.of.toLocaleString('en-US')}`;
  return {
    step: `${phase !== 'fixing' ? phase : row.spot ? 'spot-fixing' : phase}${!row.defects && row.progress ? ` ${count(row.progress)}` : ''}`,
    batch: `${row.batches ? Math.min(row.done + 1, row.batches) : row.done + 1}/${row.batches ?? '?'}`,
    defects: row.defects ? count(row.defects) : null,
  };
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

/** A row's experiment mark, right after its area: a beaker, the experiment's name on hover; nothing for none. */
export function ExperimentMark({ ledger }: { ledger?: Pick<ListedLedger, 'experiment'> | undefined }) {
  const name = ledger?.experiment?.name;
  if (!name) return null;
  return (
    <span className={s.experiment} title={`Experiment: ${name}`} role="img" aria-label={`experiment ${name}`}>
      <Icon name={icon('beaker')} size={11} />
    </span>
  );
}

/** A queued row's status marks after its area: a radio button where its delve paused for a spot fix, and a flag where a
 *  stop gate tripped at its last pass, each saying why on hover. */
export function StatusMarks({ spot, ledger }: { spot?: string | undefined; ledger?: ListedLedger | undefined }) {
  const tripped = ledger?.tripped ?? [];
  if (!spot && tripped.length === 0) return null;
  return (
    <span className={s.marks}>
      {spot && (
        <span className={s.spotMark} title={`Its delve paused: ${spot} was found again and again; a fix of ${spot} lets it go on`} role="img" aria-label={`delve paused on ${spot}`}>
          <SpotGlyph />
        </span>
      )}
      {tripped.length > 0 && (
        <span className={s.gateMark} title={`Stop ${tripped.length === 1 ? 'gate' : 'gates'} tripped at its last pass: ${tripped.join('; ')}`} role="img" aria-label="stop gate tripped">
          <Icon name={icon('ui:flag')} size={11} />
        </span>
      )}
    </span>
  );
}
