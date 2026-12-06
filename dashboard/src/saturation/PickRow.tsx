import type { ReactNode } from 'react';
import s from './LandingPanel.module.css';

/** A Landing panel row that picks `area` when clicked or keyed; a plain row with no area. */
export function Pick({ area, onPick, className, children }: { area: string | null; onPick: (id: string) => void; className: string; children: ReactNode }) {
  if (!area) return <li className={className}>{children}</li>;
  return (
    <li className={`${className} ${s.pickable}`}>
      <div role="button" tabIndex={0} className={s.fill} onClick={() => onPick(area)}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(area); } }}>{children}</div>
    </li>
  );
}
