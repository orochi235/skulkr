import type { ScourLanding } from './saturation.types';
import { LANDING_STAGES } from './landingStages';
import s from './StageBadge.module.css';

/** A landing's stage as a badge: its place in `LANDING_STAGES`, then its name; the Landing panel's rows and a landing
 *  run's live card wear it. */
export function StageBadge({ stage, conflict }: { stage: ScourLanding['stage']; conflict?: ScourLanding['conflict'] }) {
  return (
    <span className={`${s.stage} ${s[stage]}`} title={conflict ? `waiting on a conflict repair of ${conflict.area}'s branch, ${conflict.phase}` : undefined}>
      <span className={s.stageIndex}>{LANDING_STAGES.indexOf(stage) + 1}</span>{stage}{conflict && ` · conflict ${conflict.phase}`}
    </span>
  );
}
