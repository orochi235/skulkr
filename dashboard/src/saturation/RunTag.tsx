import s from './RunTag.module.css';

/** A run's number as an outlined tag, its left end tapered and cut flat, in its row's own text color while the row is
 *  highlighted (`--sk-tag-ink`): a fix run's number, scour-wide, in the fix pill's light accent
 *  (the live card's, the queue's, the Landing panel's, History's and Cycles'); or with `delve`, a delve's number across all of
 *  scour (`delveNumbersOf`), in the delve pill's color, as a fix run's is in the fix pill's; or with `spot`, a spot fix round's
 *  number, in the spot pill's; or with `triage`, a triage job's, from the sequence fix runs share, in triage's teal. `lead` spaces it from the text it leads. */
export function RunTag({ run, delve = false, spot = false, triage = false, lead = false, className }: { run: number; delve?: boolean; spot?: boolean; triage?: boolean; lead?: boolean; className?: string }) {
  return (
    <span className={[s.tag, delve && s.delve, spot && s.spot, triage && s.triage, lead && s.lead, className].filter(Boolean).join(' ')}
      aria-label={delve ? `delve ${run}` : spot ? `spot fix round ${run}` : triage ? `triage ${run}` : `fix run ${run}`}>{run}</span>
  );
}
