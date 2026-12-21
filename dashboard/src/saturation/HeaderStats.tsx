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
  /** Where a click on the stat goes, a hash. */
  href?: string;
}

/** The icon each counted thing wears, in the header and over a queue's column of it. */
export const STAT_GLYPH = { scoured: 'ui:cube', open: 'ui:warning', unlanded: 'ui:workBranch', fixing: 'ui:busy', closed: 'ui:check', questions: 'ui:unknown', untriaged: 'ui:loupe' } as const satisfies Record<string, Parameters<typeof icon>[0]>;

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

/** The header's counts over each area's own ledger: one set aside by a split, carry or fresh delve has its defects in
 *  its successor already, so counting it too would count them twice. `totals`, the service's, says how many are closed,
 *  each once; with none (an older service) "closed" is the ledgers' sum, which counts a carried defect in each area
 *  holding it. */
export const headerTotalsOf = (ledgers: readonly Pick<ListedLedger, 'id' | 'area' | 'counts'>[], totals: DefectTotals | null = null, questions: number | null = null) => {
  const own = ledgers.filter((l) => l.id === l.area);
  return {
    scoured: own.length,
    open: own.reduce((n, l) => n + l.counts.open, 0),
    unlanded: own.reduce((n, l) => n + l.counts.unlanded, 0),
    closed: totals?.closed ?? own.reduce((n, l) => n + l.counts.closed, 0),
    // The served questions list where there is one (`scour ls --json`'s `questions`), so the count agrees with the
    // Questions page; a listing from before it counts the tallies', and one from before those reads none.
    questions: questions ?? own.reduce((n, l) => n + (l.counts.questions ?? 0), 0),
  };
};

/** The header's stats, each shown only where it has something to say. */
export function headerStatsOf({ scoured, open, unlanded, closed, questions, questionsHref, untriaged = 0, spots, ejected = 0, going }: {
  scoured: number; open: number; unlanded: number; closed: number; questions: number; questionsHref?: string; untriaged?: number; spots: number; ejected?: number; going: string | null;
}): HeaderStat[] {
  const stats: (HeaderStat | false)[] = [
    { key: 'open', glyph: STAT_GLYPH.open, value: open.toLocaleString(), label: plural(open, 'defect open', 'defects open'), tone: 'found' },
    questions > 0 && { key: 'questions', glyph: STAT_GLYPH.questions, value: questions.toLocaleString(), label: plural(questions, 'open question', 'open questions'), tone: 'asked',
      why: "Defects waiting on a person's answer: a fix run's question, a design-sized defect set aside to ask, or one triage asked about, with no ruling yet. Click to answer them", ...(questionsHref ? { href: questionsHref } : {}) },
    untriaged > 0 && { key: 'untriaged', glyph: STAT_GLYPH.untriaged, value: untriaged.toLocaleString(), label: plural(untriaged, 'defect untriaged', 'defects untriaged'),
      why: 'Defects the triage stage has still to rule on or read for a shared cause, over every area on the triage queue (skulkr scour triage ls)' },
    { key: 'closed', glyph: STAT_GLYPH.closed, value: closed.toLocaleString(), ...(unlanded > 0 ? { more: { n: unlanded, tone: 'unlanded' as const } } : {}),
      label: unlanded > 0 ? `closed, and ${unlanded.toLocaleString()} fixed, not landed` : 'closed', tone: 'fixed',
      why: `Closed by a landed fix, a ruling, or the registry${unlanded > 0 ? '; +N more are fixed on a fix branch that main does not hold yet' : ''}` },
    spots > 0 && { key: 'spots', glyph: 'spot', value: spots.toLocaleString(), label: plural(spots, 'spot fix open', 'spot fixes open'), tone: 'spot' },
    ejected > 0 && { key: 'ejected', glyph: 'eject', value: ejected.toLocaleString(), label: plural(ejected, 'fix ejected', 'fixes ejected'), tone: 'ejected',
      why: "Open defects whose fix a landing reverted because its gate's failures were laid at it; each goes back to be fixed alone" },
    { key: 'scoured', glyph: STAT_GLYPH.scoured, value: scoured.toLocaleString(), label: plural(scoured, 'area scoured', 'areas scoured'),
      why: 'Areas with a ledger of their own, not counting the earlier ledgers set aside when an area was delved again or split' },
    going !== null && { key: 'going', glyph: 'ui:curveGaussian', value: going, label: 'avg', why: 'The average a delve now pays to find a defect; the limit is a multiple of it.' },
  ];
  return stats.filter((x): x is HeaderStat => x !== false);
}

/** A stat's frame: a link where it has somewhere to go. */
function StatFrame({ href, className, title, children }: { href?: string; className: string; title: string; children: ReactNode }) {
  return href ? <a href={href} className={`${className} ${s.link}`} title={title}>{children}</a> : <span className={className} title={title}>{children}</span>;
}

/** The stats as a row of glyphs and figures, ending with `tail` (the spend). */
export function HeaderStats({ stats, tail }: { stats: readonly HeaderStat[]; tail?: ReactNode }) {
  return (
    <span className={s.stats}>
      {stats.map((st) => (
        <StatFrame key={st.key} href={st.href} className={st.tone ? `${s.stat} ${toneClassOf(st.tone)}` : s.stat} title={st.why ? `${st.label}\n${st.why}` : st.label}>
          {st.glyph === 'spot' || st.glyph === 'eject'
            ? <span role="img" aria-label={st.label} className={s.glyph}>{st.glyph === 'spot' ? <SpotGlyph size={13} /> : <EjectGlyph size={13} />}</span>
            : <Icon name={icon(st.glyph)} size={13} aria-label={st.label} className={s.glyph} />}{st.value}
          {st.more && <span className={toneClassOf(st.more.tone)}>+{st.more.n.toLocaleString()}</span>}
        </StatFrame>
      ))}
      {tail}
    </span>
  );
}
