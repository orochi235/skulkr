import { usePointAt } from './pointAt';
import s from './areaNames.module.css';

/** An area's name, pointing at its cell on the map; `shown` in its place where the name is shortened, and `lit`, a
 *  prefix of it, set in yellow (a guided group's title marks the part its areas share). */
export const AreaName = ({ id, shown = id, lit = '' }: { id: string; shown?: string; lit?: string }) => (
  <span {...usePointAt(id)} title={shown === id ? undefined : id}>
    {lit && shown.startsWith(lit) ? <><span className={s.lit}>{lit}</span>{shown.slice(lit.length)}</> : shown}
  </span>
);
