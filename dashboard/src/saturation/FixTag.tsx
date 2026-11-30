import s from './FixTag.module.css';

/** A fix run's number as a tag, white on black in a white outline, its left end tapered and cut flat: the live card's,
 *  the queue's, the Landing panel's, History's and Cycles'. `lead` spaces it from the text it leads. */
export function FixTag({ run, lead = false, className }: { run: number; lead?: boolean; className?: string }) {
  return <span className={[s.tag, lead && s.lead, className].filter(Boolean).join(' ')} aria-label={`fix run ${run}`}>{run}</span>;
}
