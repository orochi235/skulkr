import type { ReactNode } from 'react';
import { useAreaPress, useSelectedAreas } from './areaSelection';
import s from './LandingPanel.module.css';

/** A Landing panel row that picks `area` when clicked or keyed, or toggles it in the selection with Cmd; a plain row with no area. */
export function Pick({ area, onPick, className, children }: { area: string | null; onPick: (id: string) => void; className: string; children: ReactNode }) {
  const press = useAreaPress(onPick);
  const selected = useSelectedAreas(null);
  if (!area) return <li className={className}>{children}</li>;
  return (
    <li className={`${className} ${s.pickable} ${selected.includes(area) ? s.picked : ''}`}>
      <div role="button" tabIndex={0} className={s.fill} onClick={(e) => press(area, e)}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); press(area, e); } }}>{children}</div>
    </li>
  );
}
