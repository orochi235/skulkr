import { useState } from 'react';

/**
 * A view setting the viewer chose, kept in this browser between visits under `skulkr.dashboard.<key>`: `[value, set,
 * keep]`, where `set` changes it for now and `keep` stores it, so a drag stores only where it ends. Storage that is
 * missing or refuses leaves the setting to last the visit. `write` turns a value into what is stored, `String` by
 * default.
 */
export function useViewerPref<T>(key: string, initial: T, read: (stored: string) => T | undefined, write: (v: T) => string = String): [T, (v: T) => void, (v: T) => void] {
  const storeKey = `skulkr.dashboard.${key}`;
  const [value, set] = useState<T>(() => {
    try {
      const stored = localStorage.getItem(storeKey);
      const got = stored === null ? undefined : read(stored);
      return got === undefined ? initial : got;
    } catch {
      return initial;
    }
  });
  const keep = (v: T) => {
    try {
      localStorage.setItem(storeKey, write(v));
    } catch {
      // Nowhere to keep it.
    }
  };
  return [value, set, keep];
}

/**
 * A view choice the viewer makes in one act (a column's metric, a sort), kept in this browser between visits as
 * `useViewerPref` keeps one: `[value, choose]`, where `choose` changes it and stores it at once.
 */
export function useViewerChoice<T>(key: string, initial: T, read: (stored: string) => T | undefined, write: (v: T) => string = String): [T, (v: T) => void] {
  const [value, set, keep] = useViewerPref(key, initial, read, write);
  return [value, (v: T) => {
    set(v);
    keep(v);
  }];
}

/** A stored size in pixels, when it is one. */
export const readSize = (s: string): number | undefined => (Number(s) > 0 ? Number(s) : undefined);
