import { createContext, useCallback, useContext, type ReactNode } from 'react';
import { usePointAt } from './pointAt';

/** The tenant's area names, id → name (`skulkr scour name`, docs/scour.md "Names"); an id with no entry shows as itself. */
const AreaNames = createContext<Readonly<Record<string, string>>>({});

/** Gives everything under it `names` to show areas by. */
export const AreaNamesProvider = ({ names, children }: { names: Readonly<Record<string, string>>; children: ReactNode }) =>
  <AreaNames.Provider value={names}>{children}</AreaNames.Provider>;

/** What an area id shows as: its name, else itself. For text that is no element, a title or a label. */
export const useAreaName = (): ((id: string) => string) => {
  const names = useContext(AreaNames);
  return useCallback((id: string) => names[id] ?? id, [names]);
};

/** An area shown by its name, its id on hover; an area with no name is its id alone. Hovered, the map points at it. */
export const AreaName = ({ id }: { id: string }) => {
  const name = useAreaName()(id);
  const point = usePointAt(id);
  return name === id ? <span {...point}>{id}</span> : <span title={id} {...point}>{name}</span>;
};
