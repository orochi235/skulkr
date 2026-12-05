import { Icon } from '@weasel-js/ui/components/Icon';
import type { ReactNode } from 'react';
import { icon } from '../icons.gen';
import s from './HeaderStats.module.css';
import { EjectGlyph } from './EjectGlyph';
import { SpotGlyph } from './SpotGlyph';

/** One readout in the page header: its glyph and figure, with what it counts (and why, where that needs saying) on hover. */
export interface HeaderStat {
  key: string;
  /** An icon's name, `spot` for the map's spot-fix mark, or `eject` for an ejected fix's. */
  glyph: Parameters<typeof icon>[0] | 'spot' | 'eject';
  value: string;
  label: string;
  why?: string;
  /** The stat's color, glyph and figure: yellow for defects found, lime for fixed, teal (the guided pill's) for open questions. */
  tone?: 'found' | 'fixed' | 'asked' | 'spot' | 'ejected';
}

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

/** The header's stats, each shown only where it has something to say. */
export function headerStatsOf({ scoured, open, fixed, questions, spots, ejected = 0, going }: {
  scoured: number; open: number; fixed: number; questions: number; spots: number; ejected?: number; going: string | null;
}): HeaderStat[] {
  const stats: (HeaderStat | false)[] = [
    { key: 'scoured', glyph: 'ui:search', value: scoured.toLocaleString(), label: plural(scoured, 'area scoured', 'areas scoured'),
      why: 'Areas with a ledger of their own, not counting the earlier ledgers set aside when an area was delved again or split' },
    { key: 'open', glyph: 'ui:warning', value: open.toLocaleString(), label: plural(open, 'defect open', 'defects open'), tone: 'found' },
    { key: 'fixed', glyph: 'ui:check', value: fixed.toLocaleString(), label: 'fixed', tone: 'fixed' },
    questions > 0 && { key: 'questions', glyph: 'ui:unknown', value: questions.toLocaleString(), label: plural(questions, 'open question', 'open questions'), tone: 'asked',
      why: "Open defects waiting on a person's answer: a fix run's question, or a design-sized defect set aside to ask, with no ruling yet (skulkr scour rule)" },
    spots > 0 && { key: 'spots', glyph: 'spot', value: spots.toLocaleString(), label: plural(spots, 'spot fix open', 'spot fixes open'), tone: 'spot' },
    ejected > 0 && { key: 'ejected', glyph: 'eject', value: ejected.toLocaleString(), label: plural(ejected, 'fix ejected', 'fixes ejected'), tone: 'ejected',
      why: "Open defects whose fix a landing reverted because its gate's failures were laid at it; each goes back to be fixed alone" },
    going !== null && { key: 'going', glyph: 'ui:curveGaussian', value: going, label: 'avg', why: 'The average a delve now pays to find a defect; the limit is a multiple of it.' },  ];
  return stats.filter((x): x is HeaderStat => x !== false);
}

/** The stats as a row of glyphs and figures, ending with `tail` (the spend). */
export function HeaderStats({ stats, tail }: { stats: readonly HeaderStat[]; tail?: ReactNode }) {
  return (
    <span className={s.stats}>
      {stats.map((st) => (
        <span key={st.key} className={st.tone ? `${s.stat} ${s[st.tone]}` : s.stat} title={st.why ? `${st.label}\n${st.why}` : st.label}>
          {st.glyph === 'spot' || st.glyph === 'eject'
            ? <span role="img" aria-label={st.label} className={s.glyph}>{st.glyph === 'spot' ? <SpotGlyph size={13} /> : <EjectGlyph size={13} />}</span>
            : <Icon name={icon(st.glyph)} size={13} aria-label={st.label} className={s.glyph} />}{st.value}
        </span>
      ))}
      {tail}
    </span>
  );
}
