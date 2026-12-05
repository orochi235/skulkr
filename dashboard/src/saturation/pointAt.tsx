import { createContext, useCallback, useContext, useMemo, useState, type PointerEvent, type ReactNode } from 'react';

/** What a name elsewhere on the page points the map at while hovered: the area (or group's frame) it names, and where
 *  the name sits in the viewport, which the arrow starts from. */
export interface Pointing {
  readonly id: string;
  readonly from: DOMRect;
}

/** Two contexts, so the names that only set it do not render again on every hover. */
const At = createContext<Pointing | null>(null);
const SetAt = createContext<(at: Pointing | null) => void>(() => {});

export const PointAtProvider = ({ children }: { children: ReactNode }) => {
  const [at, setAt] = useState<Pointing | null>(null);
  return <SetAt.Provider value={setAt}><At.Provider value={at}>{children}</At.Provider></SetAt.Provider>;
};

/** The name hovered now, or null. */
export const usePointedAt = (): Pointing | null => useContext(At);

/** Pointer handlers that point the map at `id` while the pointer is over the element they are spread on. */
export const usePointAt = (id: string) => {
  const setAt = useContext(SetAt);
  const enter = useCallback((e: PointerEvent<HTMLElement>) => setAt({ id, from: e.currentTarget.getBoundingClientRect() }), [setAt, id]);
  const leave = useCallback(() => setAt(null), [setAt]);
  return useMemo(() => ({ onPointerEnter: enter, onPointerLeave: leave }), [enter, leave]);
};
