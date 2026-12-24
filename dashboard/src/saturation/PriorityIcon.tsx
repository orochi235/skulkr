import { createContext, useContext, type ReactNode } from 'react';
import { useAreaPriority } from './areaTiers';
import { priorityText } from './priority';
import { PRIORITY_SHAPES } from './priorityShapes';
import s from './PriorityIcon.module.css';

/** The shapes as React takes markup, each one object for good: a new one would rewrite the SVG on every render. */
const MARKUP = Object.fromEntries(Object.entries(PRIORITY_SHAPES).map(([p, __html]) => [p, { __html }]));

/** Priority `priority`'s shape in an item quality's color, 1 legendary to 5 poor. */
export function PriorityIcon({ priority }: { priority: number }) {
  return <svg className={s.priorityIcon} viewBox="0 0 12 12" role="img" aria-label={`priority ${priority}`} dangerouslySetInnerHTML={MARKUP[priority]} />;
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
