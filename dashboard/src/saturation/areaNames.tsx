import { usePointAt } from './pointAt';

/** An area shown by its id; hovered, the map points at it. An area's name is its id (docs/scour.md "Names"). */
export const AreaName = ({ id }: { id: string }) => <span {...usePointAt(id)}>{id}</span>;
