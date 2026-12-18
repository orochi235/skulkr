import { Icon } from '@weasel-js/ui/components/Icon';
import type { ReactNode } from 'react';
import type { DefectTotals, ListedLedger } from './saturation.types';
import { icon } from '../icons.gen';
import s from './HeaderStats.module.css';
import { EjectGlyph } from './EjectGlyph';
import { SpotGlyph } from './SpotGlyph';

/** A stat's tone: yellow for defects found, lime for fixed, a softer lime for fixed but not landed, teal (the guided
 *  pill's) for open questions, the accent (a fix shelf's fixing tile's) for being fixed now. */
export type StatTone = 'found' | 'fixed' | 'unlanded' | 'asked' | 'fixing' | 'spot' | 'ejected';

/** The class that colors a glyph or figure in `tone`, wherever the dashboard shows that count. */
export const toneClassOf = (tone: StatTone): string => s[tone]!;

/** One readout in the page header: its glyph and figure, with what it counts (and why, where that needs saying) on hover. */
export interface HeaderStat {
  key: string;
  /** An icon's name, `spot` for the map's spot-fix mark, or `eject` for an ejected fix's. */
  glyph: Parameters<typeof icon>[0] | 'spot' | 'eject';
  value: string;
  label: string;
  why?: string;
  /** The stat's color, glyph and figure. */
  tone?: StatTone;
  /** A count appended to the figure as `+n`, in its own tone. */
  more?: { n: number; tone: StatTone };
}

/** The icon each counted thing wears, in the header and over a queue's column of it. */
export const STAT_GLYPH = { lifetime: 'ui:loupe', scoured: 'ui:cube', open: 'ui:warning', unlanded: 'ui:workBranch', fixing: 'ui:busy', closed: 'ui:check', questions: 'ui:unknown' } as const satisfies Record<string, Parameters<typeof icon>[0]>;

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

/** The header's counts over each area's own ledger: one set aside by a split, carry or fresh delve has its defects in
 *  its successor already, so counting it too would count them twice. `totals`, the service's, says how many defects were
 *  ever found (`lifetime`) and how many are closed, each once; with none (an older service) "closed" is the ledgers' sum,
 *  which counts a carried defect in each area holding it, and there is no lifetime. */
export const headerTotalsOf = (ledgers: readonly Pick<ListedLedger, 'id' | 'area' | 'counts'>[], totals: DefectTotals | null = null) => {
  const own = ledgers.filter((l) => l.id === l.area);
  return {
    scoured: own.length,
    open: own.reduce((n, l) => n + l.counts.open, 0),
    unlanded: own.reduce((n, l) => n + l.counts.unlanded, 0),
    closed: totals?.closed ?? own.reduce((n, l) => n + l.counts.closed, 0),
    lifetime: totals?.found ?? null,
    // A listing from before the count's field reads none.
    questions: own.reduce((n, l) => n + (l.counts.questions ?? 0), 0),
  };
};

/** The header's stats, each shown only where it has something to say. */
export function headerStatsOf({ scoured, open, unlanded, closed, questions, spots, ejected = 0, lifetime = null, going }: {
  scoured: number; open: number; unlanded: number; closed: number; questions: number; spots: number; ejected?: number; lifetime?: number | null; going: string | null;
}): HeaderStat[] {
  const stats: (HeaderStat | false)[] = [
    { key: 'open', glyph: STAT_GLYPH.open, value: open.toLocaleString(), label: plural(open, 'defect open', 'defects open'), tone: 'found' },
    questions > 0 && { key: 'questions', glyph: STAT_GLYPH.questions, value: questions.toLocaleString(), label: plural(questions, 'open question', 'open questions'), tone: 'asked',
      why: "Open defects waiting on a person's answer: a fix run's question, or a design-sized defect set aside to ask, with no ruling yet (skulkr scour rule)" },
    { key: 'closed', glyph: STAT_GLYPH.closed, value: closed.toLocaleString(), ...(unlanded > 0 ? { more: { n: unlanded, tone: 'unlanded' as const } } : {}),
      label: unlanded > 0 ? `closed, and ${unlanded.toLocaleString()} fixed, not landed` : 'closed', tone: 'fixed',
      why: `Closed by a landed fix, a ruling, or the registry${unlanded > 0 ? '; +N more are fixed on a fix branch that main does not hold yet' : ''}` },
    spots > 0 && { key: 'spots', glyph: 'spot', value: spots.toLocaleString(), label: plural(spots, 'spot fix open', 'spot fixes open'), tone: 'spot' },
    ejected > 0 && { key: 'ejected', glyph: 'eject', value: ejected.toLocaleString(), label: plural(ejected, 'fix ejected', 'fixes ejected'), tone: 'ejected',
      why: "Open defects whose fix a landing reverted because its gate's failures were laid at it; each goes back to be fixed alone" },
    lifetime !== null && { key: 'lifetime', glyph: STAT_GLYPH.lifetime, value: lifetime.toLocaleString(), label: `${plural(lifetime, 'defect', 'defects')} found, lifetime`,
      why: 'Every defect ever found here, open or closed, each counted once; those later ruled not a defect are included' },
    { key: 'scoured', glyph: STAT_GLYPH.scoured, value: scoured.toLocaleString(), label: plural(scoured, 'area scoured', 'areas scoured'),
      why: 'Areas with a ledger of their own, not counting the earlier ledgers set aside when an area was delved again or split' },
    going !== null && { key: 'going', glyph: 'ui:curveGaussian', value: going, label: 'avg', why: 'The average a delve now pays to find a defect; the limit is a multiple of it.' },
  ];
  return stats.filter((x): x is HeaderStat => x !== false);
}

/** The stats as a row of glyphs and figures, ending with `tail` (the spend). */
export function HeaderStats({ stats, tail }: { stats: readonly HeaderStat[]; tail?: ReactNode }) {
  return (
    <span className={s.stats}>
      {stats.map((st) => (
        <span key={st.key} className={st.tone ? `${s.stat} ${toneClassOf(st.tone)}` : s.stat} title={st.why ? `${st.label}\n${st.why}` : st.label}>
          {st.glyph === 'spot' || st.glyph === 'eject'
            ? <span role="img" aria-label={st.label} className={s.glyph}>{st.glyph === 'spot' ? <SpotGlyph size={13} /> : <EjectGlyph size={13} />}</span>
            : <Icon name={icon(st.glyph)} size={13} aria-label={st.label} className={s.glyph} />}{st.value}
          {st.more && <span className={toneClassOf(st.more.tone)}>+{st.more.n.toLocaleString()}</span>}
        </span>
      ))}
      {tail}
    </span>
  );
}
