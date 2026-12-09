import { usePointAt } from './pointAt';

/** An area shown by its id; hovered, the map points at it. An area's name is its id (docs/scour.md "Names"). */
/** An area's name, pointing at its cell on the map; `shown` in its place where the name is shortened. */
export const AreaName = ({ id, shown = id }: { id: string; shown?: string }) => <span {...usePointAt(id)} title={shown === id ? undefined : id}>{shown}</span>;
