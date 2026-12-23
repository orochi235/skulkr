import { Icon } from '@weasel-js/ui/components/Icon';
import type { ReactNode } from 'react';
import type { DefectTotals, ListedLedger } from './saturation.types';
import { icon } from '../icons.gen';
import s from './HeaderStats.module.css';
import { EjectGlyph } from './EjectGlyph';
import { linesText } from './format';
import { SpotGlyph } from './SpotGlyph';

/** A stat's tone: yellow for defects found, lime for fixed, a softer lime for fixed but not landed, violet (the guided
 *  pill's) for open questions, the accent (a fix shelf's fixing tile's) for being fixed now, bright teal (the triage
 *  pill's) for untriaged. */
export type StatTone = 'found' | 'fixed' | 'unlanded' | 'asked' | 'fixing' | 'spot' | 'ejected' | 'untriaged';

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
  /** A second figure after the first, dimmer. */
  aside?: string;
  /** Where a click on the stat goes, a hash. */
  href?: string;
}

/** The icon each counted thing wears, in the header and over a queue's column of it. */
export const STAT_GLYPH = { scoured: 'ui:cube', open: 'ui:warning', unlanded: 'ui:workBranch', fixing: 'ui:busy', closed: 'ui:check', questions: 'ui:unknown', untriaged: 'stethoscope' } as const satisfies Record<string, Parameters<typeof icon>[0]>;

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

/** The header's counts over each area's own ledger: one set aside by a split, carry or fresh delve has its defects in
 *  its successor already, so counting it too would count them twice. Each defect not closed sits in one bucket, the
 *  service's (`totals.buckets`, `defectBucketsOf`); an older service's are read from the ledgers' tallies, with
 *  `older`'s untriaged and ejected counts, which overlap the open ones there. `totals.closed` says how many are closed,
 *  each once; with none (an older service) "closed" is the ledgers' sum, which counts a carried defect in each area
 *  holding it. */
export const headerTotalsOf = (ledgers: readonly Pick<ListedLedger, 'id' | 'area' | 'counts'>[], totals: DefectTotals | null = null, questions: number | null = null,
  older: { untriaged: number; ejected: number } = { untriaged: 0, ejected: 0 }) => {
  const own = ledgers.filter((l) => l.id === l.area);
  const sum = (f: (c: ListedLedger['counts']) => number) => own.reduce((n, l) => n + (f(l.counts) || 0), 0);
  const closed = totals?.closed ?? sum((c) => c.closed);
  if (totals?.buckets) return { scoured: own.length, ...totals.buckets, closed };
  // A tally's `open` holds its questions too.
  const asked = sum((c) => c.questions ?? 0);
  return {
    scoured: own.length,
    untriaged: older.untriaged,
    // The served questions list where there is one (`scour ls --json`'s `questions`), so the count agrees with the
    // Questions page; a listing from before it counts the tallies', and one from before those reads none.
    questions: questions ?? asked,
    open: sum((c) => c.open) - asked,
    ejected: older.ejected,
    fixing: sum((c) => c.fixing ?? 0),
    unlanded: sum((c) => c.unlanded),
    closed,
  };
};

/** The header's stats, each shown only where it has something to say: the defects in the order they move, untriaged,
 *  waiting on a person, open, ejected, being fixed, and closed, with those fixed but not landed as its `+N`, each defect
 *  in one of them; then
 *  the spot fixes open, the areas scoured beside the whole project's lines (`lines`, null where not known), and the going
 *  rate. */
export function headerStatsOf({ scoured, untriaged = 0, questions, questionsHref, open, ejected = 0, fixing = 0, unlanded, closed, spots, lines = null, going }: {
  scoured: number; untriaged?: number; questions: number; questionsHref?: string; open: number; ejected?: number; fixing?: number; unlanded: number; closed: number; spots: number; lines?: number | null; going: string | null;
}): HeaderStat[] {
  const stats: (HeaderStat | false)[] = [
    untriaged > 0 && { key: 'untriaged', glyph: STAT_GLYPH.untriaged, value: untriaged.toLocaleString(), label: plural(untriaged, 'defect untriaged', 'defects untriaged'), tone: 'untriaged',
      why: 'Open defects the triage stage has still to read for a shared cause, over every area on the triage queue (skulkr scour triage ls)' },
    questions > 0 && { key: 'questions', glyph: STAT_GLYPH.questions, value: questions.toLocaleString(), label: plural(questions, 'open question', 'open questions'), tone: 'asked',
      why: "Defects waiting on a person's answer: a fix run's question, a design-sized defect set aside to ask, or one triage asked about, with no ruling yet. Click to answer them", ...(questionsHref ? { href: questionsHref } : {}) },
    { key: 'open', glyph: STAT_GLYPH.open, value: open.toLocaleString(), label: plural(open, 'defect open', 'defects open'), tone: 'found',
      why: 'Open defects waiting for a fix run, not counting those untriaged, waiting on a person, or ejected' },
    ejected > 0 && { key: 'ejected', glyph: 'eject', value: ejected.toLocaleString(), label: plural(ejected, 'fix ejected', 'fixes ejected'), tone: 'ejected',
      why: "Open defects whose fix a landing reverted because its gate's failures were laid at it; each goes back to be fixed alone" },
    fixing > 0 && { key: 'fixing', glyph: STAT_GLYPH.fixing, value: fixing.toLocaleString(), label: plural(fixing, 'defect being fixed', 'defects being fixed'), tone: 'fixing',
      why: 'Defects a fix run has out now' },
    { key: 'closed', glyph: STAT_GLYPH.closed, value: closed.toLocaleString(), ...(unlanded > 0 ? { more: { n: unlanded, tone: 'unlanded' as const } } : {}),
      label: unlanded > 0 ? `closed, and ${unlanded.toLocaleString()} fixed, not landed` : 'closed', tone: 'fixed',
      why: `Closed by a landed fix, a ruling, or the registry${unlanded > 0 ? '; +N more are fixed on a fix branch that main does not hold yet' : ''}` },
    spots > 0 && { key: 'spots', glyph: 'spot', value: spots.toLocaleString(), label: plural(spots, 'spot fix open', 'spot fixes open'), tone: 'spot' },
    { key: 'scoured', glyph: STAT_GLYPH.scoured, value: scoured.toLocaleString(), ...(lines ? { aside: linesText(lines) } : {}),
      label: `${plural(scoured, 'area scoured', 'areas scoured')}${lines ? `, in a project of ${lines.toLocaleString()} lines` : ''}`,
      why: `Areas with a ledger of their own, not counting the earlier ledgers set aside when an area was delved again or split${lines ? "; the lines are every area's, scoured or not, on main" : ''}` },
    going !== null && { key: 'going', glyph: 'ui:curveGaussian', value: going, label: 'avg', why: 'The average a delve now pays to find a defect; the limit is a multiple of it.' },
  ];
  return stats.filter((x): x is HeaderStat => x !== false);
}

/** A stat's frame: a link where it has somewhere to go. */
function StatFrame({ href, className, title, children }: { href?: string; className: string; title: string; children: ReactNode }) {
  return href ? <a href={href} className={`${className} ${s.link}`} title={title}>{children}</a> : <span className={className} title={title}>{children}</span>;
}

/** The project's size: every area's lines (`areaLines`, which holds a cut area as its parts), or null with none served. */
export const projectLinesOf = (areaLines: Readonly<Record<string, number>>): number | null =>
  Object.values(areaLines).reduce((n, l) => n + l, 0) || null;

/** The stats as a row of glyphs and figures, ending with `tail` (the spend). */
export function HeaderStats({ stats, tail }: { stats: readonly HeaderStat[]; tail?: ReactNode }) {
  return (
    <span className={s.stats}>
      {stats.map((st) => (
        <StatFrame key={st.key} href={st.href} className={st.tone ? `${s.stat} ${toneClassOf(st.tone)}` : s.stat} title={st.why ? `${st.label}\n${st.why}` : st.label}>
          {st.glyph === 'spot' || st.glyph === 'eject'
            ? <span role="img" aria-label={st.label} className={s.glyph}>{st.glyph === 'spot' ? <SpotGlyph size={13} /> : <EjectGlyph size={13} />}</span>
            : <Icon name={icon(st.glyph)} size={13} aria-label={st.label} className={s.glyph} />}{st.value}
          {st.aside && <span className={s.aside}>{st.aside}</span>}
          {st.more && <span className={toneClassOf(st.more.tone)}>+{st.more.n.toLocaleString()}</span>}
        </StatFrame>
      ))}
      {tail}
    </span>
  );
}
