import { createContext, useContext, useMemo } from 'react';
import { priorityOf } from './priority';

/** The tenant's tiers by area, as the tier route lists them; null until they load, or on a page without them. */
const AreaTiers = createContext<Readonly<Record<string, string>> | null>(null);
export const AreaTiersProvider = AreaTiers.Provider;

/** An area's priority (1 first), null until the tiers load. */
export type PriorityLookup = (area: string) => number | null;

/** A set-aside ledger's id: its area's, then ten hex digits. */
const SET_ASIDE = /\.[0-9a-f]{10}(-\d+)?$/;

/** The priority lookup, from the nearest `AreaTiersProvider`; a set-aside ledger's id reads as its area's. */
export function useAreaPriority(): PriorityLookup {
  const tiers = useContext(AreaTiers);
  return useMemo(() => (area: string) => (tiers ? priorityOf(tiers[area.replace(SET_ASIDE, '')]) : null), [tiers]);
}
