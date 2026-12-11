import { Icon } from '@weasel-js/ui/components/Icon';
import { icon } from '../icons.gen';
import { countsOfTally } from './fixStatus';
import { STAT_GLYPH, toneClassOf, type StatTone } from './HeaderStats';
import type { DefectTally } from './saturation.types';
import s from './TallyMarks.module.css';
import { WrenchGlyph } from './WrenchGlyph';

/** One state's mark: its glyph and tone as the header and queues show it, and how many of the defects stand there. */
export interface TallyMark {
  key: 'closed' | 'unlanded' | 'fixing' | 'questions' | 'open';
  /** An icon's name, or `wrench` for the fix queue's own mark, which no icon set has. */
  glyph: (typeof STAT_GLYPH)[keyof typeof STAT_GLYPH] | 'wrench';
  tone: StatTone;
  n: number;
  label: string;
}

/** A tally's non-zero states, closed first and open last, each defect in one: open leaves out the questions
 *  `countsOfTally` counts in it, which have their own mark. */
export const tallyMarksOf = (tally: DefectTally): TallyMark[] => {
  const c = countsOfTally(tally);
  const marks: TallyMark[] = [
    { key: 'closed', glyph: STAT_GLYPH.closed, tone: 'fixed', n: c.closed, label: 'closed' },
    { key: 'unlanded', glyph: STAT_GLYPH.unlanded, tone: 'unlanded', n: c.unlanded, label: 'fixed, not landed' },
    { key: 'fixing', glyph: STAT_GLYPH.fixing, tone: 'fixing', n: c.fixing, label: 'fixing' },
    { key: 'questions', glyph: STAT_GLYPH.questions, tone: 'asked', n: c.questions, label: 'question' },
    { key: 'open', glyph: 'wrench', tone: 'found', n: c.open - c.questions, label: 'open, back on the fix queue' },
  ];
  return marks.filter((m) => m.n > 0);
};

/** A fix run's tally as a row of colored marks, each with its count; the words are the row's hover. */
export function TallyMarks({ tally, className }: { tally: DefectTally; className?: string }) {
  const marks = tallyMarksOf(tally);
  return (
    <span className={className ? `${s.marks} ${className}` : s.marks}>
      {marks.map((m) => (
        <span key={m.key} className={`${s.mark} ${toneClassOf(m.tone)}`}>
          {m.glyph === 'wrench'
            ? <span role="img" aria-label={m.label} className={s.glyph}><WrenchGlyph size={10} /></span>
            : <Icon name={icon(m.glyph)} size={10} aria-label={m.label} className={s.glyph} />}{m.n}
        </span>
      ))}
    </span>
  );
}
