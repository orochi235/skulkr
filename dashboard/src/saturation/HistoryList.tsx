import { Fragment } from 'react';
import { areasMark } from './areaMenu';
import { useAreaPress, useSelectedAreas } from './areaSelection';
import { AreaName } from './areaNames';
import { ageText, usd } from './format';
import type { ScourHistoryRow } from './saturation.types';
import { DoesPill } from './does';
import s from './HistoryList.module.css';
import { delveNumbersOf } from './delveNumbers';
import { RunTag } from './RunTag';
import { SpotGlyph } from './SpotGlyph';
import { fixResultOf, rowAreasOf, rowPickOf } from './historyRows';
import { TallyMarks } from './TallyMarks';

const pad = (n: number) => String(n).padStart(2, '0');

/** When a run ended (or started, while it runs) in local time: `14:11` today, `11-27 21:50` on an earlier day. */
export const whenText = (iso: string | null, now: Date = new Date()): string => {
  if (!iso) return '–';
  const d = new Date(iso);
  const time = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return d.toDateString() === now.toDateString() ? time : `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${time}`;
};

/** How a triage job resolved its defects, each outcome it gave with its count: those sent to fix (ruled so, or read and
 *  left queued), the symptoms of a shared cause among them; questions answered, forwarded, and newly raised; and the
 *  rest. An answered question is also counted by how it was answered. A row from before the split says only `asked`. */
const triageResultOf = (r: ScourHistoryRow): string => {
  if (r.failed) return 'failed';
  const toFix = (r.fix ?? 0) + (r.read ?? 0);
  const symptoms = r.symptoms ? ` (${r.symptoms} ${r.symptoms === 1 ? 'symptom' : 'symptoms'} of ${r.causes} ${r.causes === 1 ? 'cause' : 'causes'})` : '';
  const outcomes: [number | undefined, string][] = [
    [toFix, `to fix${symptoms}`],
    [r.answered, 'answered'],
    ...(r.answered === undefined ? [[r.ask, 'asked'] as [number | undefined, string]] : [[r.forwarded, 'forwarded'], [r.raised, 'raised']] as [number | undefined, string][]),
    [r.dismiss, 'dismissed'], [r.fixed, 'already fixed'], [r.filed, 'filed'], [r.left, 'undecided'],
  ];
  return outcomes.filter(([n]) => n).map(([n, word]) => `${n} ${word}`).join(' · ') || 'nothing resolved';
};

/** A run's outcome in a few words: a delve's passes and the defects it found first, a fix run's fixed of its defects, a
 *  split's one ledger into its parts. */
export const resultText = (r: ScourHistoryRow): string => {
  if (r.kind === 'fix' || r.kind === 'spot') {
    const t = r.tally;
    // Fixed as the column read before tallies: landed or ruled fixed, or fixed on a branch; not dismissed or filed.
    const fixed = t ? (t.closedBy.landed ?? 0) + (t.closedBy['ruled fixed'] ?? 0) + t.landing + t.fixed : r.fixed ?? 0;
    return `${fixed}/${r.defects ?? 0} fixed`;
  }
  if (r.kind === 'split') return `1 → ${r.parts?.length ?? 0}`;
  if (r.kind === 'triage') return triageResultOf(r);
  const passes = (r.to ?? 0) - (r.from ?? 0) + 1;
  return `${passes} ${passes === 1 ? 'pass' : 'passes'} · ${r.found ?? 0} new`;
};

/** A row's hover text: the run, its passes or batches, its span, what it spent, and why it ended. */
export const historyTitleOf = (r: ScourHistoryRow): string => {
  const what = r.kind === 'fix'
    ? `fix run ${r.run} on ${(r.areas ?? []).join(', ')}: ${r.batches} ${r.batches === 1 ? 'batch' : 'batches'}, ${fixResultOf(r)}`
    : r.kind === 'spot' ? `spot fix round ${r.round} on ${(r.areas ?? []).join(', ')}: ${r.fixed}/${r.defects} fixed`
    : r.kind === 'triage' ? `triage${r.run !== undefined ? ` ${r.run}` : ''} of ${r.area}: ${triageResultOf(r)}${r.failed ? `, ${r.failed}` : ''}`
    : r.kind === 'split' ? `${r.moved ? `carried files of ${r.area} into` : `split ${r.area} into`} ${(r.parts ?? []).join(', ')}, with ${r.defects ?? 0} ${r.defects === 1 ? 'defect' : 'defects'}`
    : `delve on ${r.ledger}: passes ${r.from}–${r.to} (${(r.sources ?? []).join(', ')}), ${r.found} new`;
  const span = `${r.started ? new Date(r.started).toLocaleString() : '?'} → ${r.running ? 'running' : r.ended ? new Date(r.ended).toLocaleString() : 'never finished'}`;
  const why = r.why ? `\nstopped: ${r.why}` : '';
  const derived = r.derived ? (r.kind === 'split' ? '\n(read back from its parts\' ledgers)' : '\n(read back from its ledger\'s pass times)') : '';
  const click = r.kind === 'split' ? '\nClick for what moved.' : '';
  return `${what}\n${span}${r.usd === null ? '' : ` · ${usd(r.usd)}`}${why}${derived}${click}`;
};

/** A row's tag: a fix run's number, a spot fix round's, a triage job's, or a delve's within scour (`numbers`). */
const tagOf = (r: ScourHistoryRow, numbers: ReadonlyMap<ScourHistoryRow, number>) => {
  if (r.kind === 'fix') return r.run !== undefined && <RunTag run={r.run} lead className={s.tag} />;
  if (r.kind === 'spot') return r.round !== undefined && <RunTag run={r.round} spot lead className={s.tag} />;
  if (r.kind === 'triage') return r.run !== undefined && <RunTag run={r.run} triage lead className={s.tag} />;
  return numbers.has(r) && <RunTag run={numbers.get(r)!} delve lead className={s.tag} />;
};

/** The most rows the History tab lists. */
const SHOWN = 100;

/** The left column's History pane, between the queue and the area list: its head counts the runs, its list is
 *  `HistoryList`'s. */
export function HistoryPanel({ rows, picked, onPick }: { rows: readonly ScourHistoryRow[]; picked: string | null; onPick: (id: string) => void }) {
  return (
    <section className={s.pane} aria-label="Scour history">
      <header className={s.head}>
        <h2 className={s.title}>History</h2>
        <span className={s.count}>{rows.length.toLocaleString('en-US')} runs</span>
      </header>
      <HistoryList rows={rows} picked={picked} onPick={onPick} />
    </section>
  );
}

/** The first `SHOWN` runs scour has done, running ones first (`scourHistoryOf`'s order): how long ago, delve or fix, the area led by its
 *  run's tag (a fix run's number, a delve's within its area), the outcome and the spend. A row picks its ledger, or
 *  toggles its areas in the selection with Cmd. */
export function HistoryList({ rows, picked, onPick }: { rows: readonly ScourHistoryRow[]; picked: string | null; onPick: (id: string) => void }) {
  const selected = useSelectedAreas(picked);
  const press = useAreaPress(onPick);
  if (rows.length === 0) return <p className={s.empty}>No delve or fix run yet.</p>;
  const now = new Date();
  const numbers = delveNumbersOf(rows);
  return (
    <div className={s.scroll}>
      <div className={`${s.cells} ${s.columns}`} aria-hidden="true">
        <span className={s.num}>Age</span><span /><span>Area</span><span className={s.num}>Result</span>
      </div>
      <ol className={s.list}>
        {rows.slice(0, SHOWN).map((r) => {
          const id = rowPickOf(r);
          const several = rowAreasOf(r).length > 0;
          const areas = several ? r.areas! : r.kind === 'split' ? [] : [id];
          const on = id === picked || areas.some((a) => selected.includes(a));
          return (
            <li key={`${r.kind}-${r.run ?? r.round ?? ''}-${id}-${r.from ?? ''}-${r.ended ?? r.started ?? ''}`} className={on ? `${s.row} ${s.picked}` : s.row} {...areasMark(areas, id)}>
              <button type="button" className={`${s.cells} ${s.pick}`} title={`${historyTitleOf(r)}${several ? '\nClick for its areas together.' : ''}`} onClick={(e) => { if (id) press(areas, e, id); }}>
                <span className={`${s.num} ${s.when}`}>{ageText(r.running ? r.started : r.ended ?? r.started, now.getTime())}</span>
                <DoesPill does={r.kind === 'fix' && r.spot ? 'spot' : r.kind === 'fix' && r.guided ? 'guided' : r.kind} className={s.kind} />
                <span className={s.area}>{tagOf(r, numbers)}{r.spotDefect && <SeenOutMark defect={r.spotDefect} />}{r.kind === 'spot' || several ? (r.areas ?? []).map((a, i) => <Fragment key={a}>{i > 0 && ', '}<AreaName id={a} /></Fragment>) : <AreaName id={r.kind === 'split' ? r.area ?? r.ledger ?? '' : id} />}</span>
                {(r.kind === 'fix' || r.kind === 'spot') && r.tally
                  ? <TallyMarks tally={r.tally} className={`${s.num} ${s.tally}`} />
                  : <span className={`${s.num} ${r.running ? s.live : ''}`}>{resultText(r)}</span>}
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** A delve that stopped for a spot fix, marked as the map marks one. */
function SeenOutMark({ defect }: { defect: string }) {
  return (
    <span className={s.spot} title={`Stopped for a spot fix of ${defect}`} role="img" aria-label={`stopped for a spot fix of ${defect}`}>
      <SpotGlyph />
    </span>
  );
}
