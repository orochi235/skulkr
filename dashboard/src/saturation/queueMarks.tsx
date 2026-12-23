import { Icon } from '@weasel-js/ui/components/Icon';
import { icon } from '@dash/icons.gen';
import { klocText, sizeOf } from './format';
import { KlocTint } from './KlocTint';
import type { FixQueueRow, ListedLedger } from './saturation.types';
import { SpotGlyph } from './SpotGlyph';
import { STAT_GLYPH } from './HeaderStats';
import { plural } from '@dash/audits/runData';
import s from './ScourQueue.module.css';

/** A live fix queue row's cells, for the columns a queued row fills (`fixingTextOf` in `src/scourFixQueue.mjs` formats
 *  `queue ls` from the same fields): `step`, its batch's phase after the area, with that step's count where the run
 *  reports no defects (a service older than that); and `defects`, the run's defects worked through across every batch. */
export const fixingCellsOf = (row: FixQueueRow): { step: string; defects: string | null } => {
  const phase = row.phase ?? 'fixing';
  const count = (c: { done: number; of: number }) => `${c.done.toLocaleString('en-US')}/${c.of.toLocaleString('en-US')}`;
  return {
    step: `${phase !== 'fixing' ? phase : row.spot ? 'spot-fixing' : phase}${!row.defects && row.progress ? ` ${count(row.progress)}` : ''}`,
    defects: row.defects ? count(row.defects) : null,
  };
};

const DIGITS = [s.digits1!, s.digits2!, s.digits3!, s.digits4!];

/** The class sizing a list's place column for its widest place number, `count`. */
export const placeClassFor = (count: number): string => DIGITS[Math.min(String(Math.max(count, 1)).length, DIGITS.length) - 1]!;

/** A bumped row's mark: a bolt before its area, for an area put at the queue's head by hand. */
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

/** What rides after a queued area's name in the delve and triage queues: its experiment, status marks, and size. */
export function AreaBadges({ ledger }: { ledger: ListedLedger | undefined }) {
  const size = ledger ? sizeOf(ledger) : null;
  return (
    <>
      <ExperimentMark ledger={ledger} /><StatusMarks ledger={ledger} questions={ledger?.counts.questions} />
      {size != null && <KlocTint lines={size} className={`${s.size} ${s.lines}`}>({klocText(size)}k)</KlocTint>}
    </>
  );
}

/** A queued row's status marks after its area: a radio button where its delve paused for a spot fix, a flag where a
 *  stop gate tripped at its last pass, and a pill counting its open questions, each saying why on hover. */
export function StatusMarks({ spot, ledger, questions, untriaged }: { spot?: string | undefined; ledger?: ListedLedger | undefined; questions?: number | null | undefined; untriaged?: number | undefined }) {
  const tripped = ledger?.tripped ?? [];
  const asked = questions ?? 0;
  const unread = untriaged ?? 0;
  if (!spot && tripped.length === 0 && asked === 0 && unread === 0) return null;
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
      {asked > 0 && (
        <span className={s.questionPill} title={`${plural(asked, 'open question')}, waiting on a ruling (skulkr scour rule)`} role="img" aria-label={plural(asked, 'open question')}>
          <Icon name={icon(STAT_GLYPH.questions)} size={10} />{asked}
        </span>
      )}
      {unread > 0 && (
        <span className={s.triagePill} title={`${plural(unread, 'defect')} the triage stage has still to read for a shared cause (skulkr scour triage ls)`} role="img" aria-label={`${plural(unread, 'defect')} untriaged`}>
          <Icon name={icon(STAT_GLYPH.untriaged)} size={10} />{unread}
        </span>
      )}
    </span>
  );
}
