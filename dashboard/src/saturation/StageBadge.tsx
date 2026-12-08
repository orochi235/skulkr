import type { ScourLanding } from './saturation.types';
import { LANDING_STAGES } from './landingStages';
import s from './StageBadge.module.css';

/** A landing's stage as a badge: its place in `LANDING_STAGES`, counted from 1, then its name; the Landing panel's rows and a landing
 *  run's live card wear it. */
export function StageBadge({ stage, repairs = [] }: { stage: ScourLanding['stage']; repairs?: ScourLanding['repairs'] }) {
  const [r] = repairs;
  return (
    <span className={`${s.stage} ${s[stage]}`} title={r ? repairs.map((x) => `waiting on a ${x.kind} repair of ${x.area}'s branch, ${x.phase}`).join('; ') : undefined}>
      <span className={s.stageIndex}>{LANDING_STAGES.indexOf(stage) + 1}</span>{stage}{r && ` · ${r.kind === 'conflict' ? 'conflict ' : ''}${r.phase}`}
    </span>
  );
}
