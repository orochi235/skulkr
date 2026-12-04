import { useEffect, useRef } from 'react';

/** The most picks the history keeps; the oldest go first. */
const KEEP = 100;

/** Where a pick history stands: the areas picked, oldest first, and the one shown. */
export interface PickTrail { readonly ids: readonly string[]; readonly at: number }

export const EMPTY_TRAIL: PickTrail = { ids: [], at: -1 };

/** `trail` with `id` picked: the picks ahead of where it stood dropped, as a browser drops its forward pages. A clear,
 *  or the area already shown, adds nothing. */
export function withPick(trail: PickTrail, id: string | null): PickTrail {
  if (id === null || trail.ids[trail.at] === id) return trail;
  const ids = [...trail.ids.slice(0, trail.at + 1), id].slice(-KEEP);
  return { ids, at: ids.length - 1 };
}

/** `trail` stepped `by` picks (-1 back, 1 forward); null where there is none that way. */
export function steppedIn(trail: PickTrail, by: -1 | 1): PickTrail | null {
  const at = trail.at + by;
  return at < 0 || at >= trail.ids.length ? null : { ids: trail.ids, at };
}

/** Whether a key press belongs to a field being typed in rather than to the page. */
const typing = (e: KeyboardEvent): boolean => {
  const el = e.target instanceof HTMLElement ? e.target : null;
  return Boolean(el && (el.isContentEditable || el.closest('input, textarea, select, [role="textbox"]')));
};

/**
 * Every area picked, however it was picked, kept as a history `[` steps back through and `]` forward, as a browser's
 * Back and Forward do, `go` showing the area stepped to.
 */
export function usePickHistory(picked: string | null, go: (id: string) => void): void {
  const trail = useRef(EMPTY_TRAIL);
  const goRef = useRef(go);
  goRef.current = go;
  useEffect(() => { trail.current = withPick(trail.current, picked); }, [picked]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.key !== '[' && e.key !== ']') || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented || typing(e)) return;
      const next = steppedIn(trail.current, e.key === '[' ? -1 : 1);
      if (!next) return;
      e.preventDefault();
      trail.current = next;
      goRef.current(next.ids[next.at]!);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
