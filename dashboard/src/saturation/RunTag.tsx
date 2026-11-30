import s from './RunTag.module.css';

/** A run's number as a tag, its left end tapered and cut flat: a fix run's number, scour-wide, white in a white outline
 *  (the live card's, the queue's, the Landing panel's, History's and Cycles'); or with `delve`, a delve's number within
 *  its area (`delveNumbersOf`), in the delve pill's color. `lead` spaces it from the text it leads. */
export function RunTag({ run, delve = false, lead = false, className }: { run: number; delve?: boolean; lead?: boolean; className?: string }) {
  return (
    <span className={[s.tag, delve && s.delve, lead && s.lead, className].filter(Boolean).join(' ')}
      aria-label={delve ? `delve ${run} of this area` : `fix run ${run}`}>{run}</span>
  );
}
