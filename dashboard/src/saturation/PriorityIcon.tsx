import { createContext, useContext, type ReactNode } from 'react';
import { useAreaPriority } from './areaTiers';
import { priorityText } from './priority';
import s from './PriorityIcon.module.css';

/** A star of `n` points about the 12-unit box's center, its inner corners at `inner` of its tips' radius. */
const starPoints = (n: number, inner: number, r = 5.8, cy = 6.2): string =>
  Array.from({ length: 2 * n }, (_, i) => {
    const a = (Math.PI * i) / n - Math.PI / 2;
    const d = i % 2 ? r * inner : r;
    return `${(6 + d * Math.cos(a)).toFixed(2)},${(cy + d * Math.sin(a)).toFixed(2)}`;
  }).join(' ');

/** Each priority's shape, filled in its ramp color: 1 a nine-pointed star, 2 a five-pointed one, 3 a circle, 4 a
 *  ring as wide, 5 a smaller circle. */
const PRIORITY_SHAPES: Readonly<Record<number, ReactNode>> = {
  1: <polygon points={starPoints(9, 0.4, 6, 6.18)} />,
  2: <polygon points={starPoints(5, 0.42)} />,
  3: <circle cx={6} cy={6} r={4.6} />,
  4: <circle className={s.ring} cx={6} cy={6} r={3.9} />,
  5: <circle cx={6} cy={6} r={3.2} />,
};

/** Priority `priority`'s shape in an item quality's color, 1 legendary to 5 poor. */
export function PriorityIcon({ priority }: { priority: number }) {
  return <svg className={`${s.priorityIcon} ${s[`p${priority}`] ?? ''}`} viewBox="0 0 12 12" role="img" aria-label={`priority ${priority}`}>{PRIORITY_SHAPES[priority]}</svg>;
}

const Unmarked = createContext(false);

/** Area names within wear no priority icon: a table that gives the priority a column of its own. */
export const UnmarkedNames = ({ children }: { children: ReactNode }) => <Unmarked.Provider value>{children}</Unmarked.Provider>;

/** Area `id`'s priority icon, set small before its name, or full size with `titled`; nothing until the tiers load, or within `UnmarkedNames`. */
export function PriorityMark({ id, titled = false }: { id: string; titled?: boolean }) {
  const priority = useAreaPriority()(id);
  if (useContext(Unmarked) || priority === null) return null;
  return <span className={titled ? `${s.mark} ${s.titled}` : s.mark} title={priorityText(priority)}><PriorityIcon priority={priority} /></span>;
}
