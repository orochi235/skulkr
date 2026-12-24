import { PriorityMark } from './PriorityIcon';
import { usePointAt } from './pointAt';
import s from './areaNames.module.css';

/** An area's name, pointing at its cell on the map and naming the area to a right-click (`areasUnder`); `shown` in its place where the name is shortened, and `lit`, a
 *  prefix of it, set in yellow (a guided group's title marks the part its areas share). Its priority's icon comes before it, full size
 *  with `titled`, as on a run's card (`PriorityMark`). */
export const AreaName = ({ id, shown = id, lit = '', titled = false }: { id: string; shown?: string; lit?: string; titled?: boolean }) => (
  <span {...usePointAt(id)} data-area={id} title={shown === id ? undefined : id}>
    <PriorityMark id={id} titled={titled} />{lit && shown.startsWith(lit) ? <><span className={s.lit}>{lit}</span>{shown.slice(lit.length)}</> : shown}
  </span>
);
