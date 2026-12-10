/** Levels the page has set and the listing does not show yet, laid over the listing so the map shows them at once. */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { DEFAULT_PRIORITY, ignoredBy, priorityOf, type TierLevel } from './priority';

type Tiers = Readonly<Record<string, string>>;

/** An ask the listing has not caught up with is let go after this long. */
export const ASKED_TIER_MS = 90_000;

/** The listed level `listed` becomes once `asked` lands: ignoring and a priority are set apart, each keeping the other. */
export const levelAfter = (listed: string | undefined, asked: TierLevel): string | undefined => {
  const off = asked === 'off' ? true : asked === 'on' ? false : ignoredBy(listed);
  const priority = asked === 'off' || asked === 'on' ? priorityOf(listed) : Number(asked);
  const word = priority === DEFAULT_PRIORITY ? '' : String(priority);
  return off ? (word ? `off ${word}` : 'off') : word || undefined;
};

const sameLevel = (a: string | undefined, b: string | undefined) => ignoredBy(a) === ignoredBy(b) && priorityOf(a) === priorityOf(b);

interface Asked { readonly level: string | undefined; readonly at: number }

/** `listed` with the page's own asks over it, and `ask(id, level)`, which lays one on (or, given null, takes it off). */
export function useAskedTiers(listed: Tiers | null): [Tiers | null, (id: string, level: TierLevel | null) => void] {
  const [asked, setAsked] = useState<ReadonlyMap<string, Asked>>(new Map());
  const ask = useCallback((id: string, level: TierLevel | null) => setAsked((now) => {
    const next = new Map(now);
    if (level === null) next.delete(id);
    else next.set(id, { level: levelAfter(listed?.[id] ?? now.get(id)?.level, level), at: Date.now() });
    return next;
  }), [listed]);
  useEffect(() => {
    if (!listed || asked.size === 0) return;
    const now = Date.now();
    const left = [...asked].filter(([id, a]) => now - a.at <= ASKED_TIER_MS && !sameLevel(listed[id], a.level));
    if (left.length !== asked.size) setAsked(new Map(left));
  }, [listed, asked]);
  const shown = useMemo(() => {
    if (!listed || asked.size === 0) return listed;
    const out: Record<string, string> = { ...listed };
    for (const [id, a] of asked) {
      if (a.level === undefined) delete out[id];
      else out[id] = a.level;
    }
    return out;
  }, [listed, asked]);
  return [shown, ask];
}
