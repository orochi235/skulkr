import { useRef, type ReactNode } from 'react';

/**
 * Row elements kept across renders: `cached(key, deps, make)` answers the element it made last time for `key` while
 * every one of `deps` is the same value, so React skips that row. A refresh every 5 seconds rebuilt and re-rendered
 * every queue row while runs were live, keeping a tab's core busy (2026-12-09).
 */
export function useRowCache(): (key: string, deps: readonly unknown[], make: () => ReactNode) => ReactNode {
  const rows = useRef(new Map<string, { deps: readonly unknown[]; node: ReactNode }>());
  return (key, deps, make) => {
    const was = rows.current.get(key);
    if (was && was.deps.length === deps.length && was.deps.every((d, i) => Object.is(d, deps[i]))) return was.node;
    const node = make();
    rows.current.set(key, { deps, node });
    return node;
  };
}

/** `next`, each item that reads the same as one in `prev` (by `keyOf`) replaced by that one, so an unchanged item keeps
 *  its identity across refreshes; `prev`, the texts last seen, is updated in place. */
export function keepUnchanged<T>(prev: Map<string, { text: string; item: T }>, next: readonly T[], keyOf: (item: T) => string): T[] {
  const seen = new Set<string>();
  const out = next.map((item) => {
    const key = keyOf(item);
    seen.add(key);
    const text = JSON.stringify(item);
    const was = prev.get(key);
    if (was && was.text === text) return was.item;
    prev.set(key, { text, item });
    return item;
  });
  for (const key of prev.keys()) if (!seen.has(key)) prev.delete(key);
  return out;
}
