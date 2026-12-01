import s from './RunTag.module.css';

/** A run's number as a tag, its left end tapered and cut flat: a fix run's number, scour-wide, in the fix pill's light accent
 *  (the live card's, the queue's, the Landing panel's, History's and Cycles'); or with `delve`, a delve's number across all of
 *  scour (`delveNumbersOf`), white in a white outline. `lead` spaces it from the text it leads. A letter leads the number: `f` for a fix run, `d` for a delve. */
export function RunTag({ run, delve = false, lead = false, className }: { run: number; delve?: boolean; lead?: boolean; className?: string }) {
  return (
    <span className={[s.tag, delve && s.delve, lead && s.lead, className].filter(Boolean).join(' ')}
      aria-label={delve ? `delve ${run}` : `fix run ${run}`}>{delve ? 'd' : 'f'}{run}</span>
  );
}
