/** The gates table as the Stop gates tab edits it: the machine's or one repository's own rows, read from and set at the
 *  dev server (`skulkr gates --json`). Nothing of it is kept in this browser. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { SNAPSHOT, gatesUrlFor, machineGatesUrlFor, type SettingsUrl } from '@dash/dataSource';
import type { Scope } from './ScopeSwitch';

/** A row's value: a gate's switch and threshold, or a count, which has no switch. The price is dollars or a multiple of
 *  the going rate. */
export interface GateCells { readonly on?: boolean; readonly at: number | { readonly times: number } }
/** A row as listed: `stored` where the scope's own file sets it, and in a repository's scope the machine's row beside it. */
export interface GateRow extends GateCells { readonly row: string; readonly stored: boolean; readonly machine?: GateCells }
interface Listing { readonly rows: readonly GateRow[]; readonly tenants?: readonly { readonly name: string; readonly rows: readonly string[] }[] }

/** The built-in rows, for a page with no server to ask, in the order the tab lists them. */
export const BUILT_IN_GATES: readonly GateRow[] = ([
  ['unseen', 1, true], ['new', 0.2, false], ['price', { times: 4 }, true], ['yield', 1, false], ['found', 0.9, false], ['seen', 5, true],
  ['need', 1], ['min', 3], ['perDelve', 3], ['max', 40],
] as const).map(([row, at, on]) => ({ row, stored: false, at, ...(on === undefined ? {} : { on }) }));

const urlFor = (scope: Scope): SettingsUrl | null => (scope === null ? machineGatesUrlFor(import.meta.env.BASE_URL) : gatesUrlFor(import.meta.env.BASE_URL, scope));
const keyOf = (scope: Scope) => scope ?? '';
/** A row's name in the server's query. */
const queryKey = (row: string) => (row === 'perDelve' ? 'per-delve' : row);

let last: Promise<unknown> = Promise.resolve();
/** One request at a time, in the order asked: a change writes its file whole, and a read asked for before a change must
 *  not answer after it. */
const ask = (url: string, method: 'GET' | 'POST'): Promise<Listing> => {
  const turn = last.then(async () => {
    const res = await fetch(url, { method, cache: 'no-store' });
    if (!res.ok) throw new Error((await res.text()) || `${res.status}`);
    const listing = (await res.json()) as Listing;
    if (!Array.isArray(listing.rows)) throw new Error('this server does not serve the gates table');
    return listing;
  });
  last = turn.catch(() => {});
  return turn;
};

/** Clears every row of the machine's table, back to built in: what the prefs dialog's Reset all does to it. */
export const resetMachineGates = async (): Promise<void> => {
  const url = urlFor(null);
  if (url) await ask(url({ unset: BUILT_IN_GATES.map((r) => queryKey(r.row)).join(',') }), 'POST');
};

/** `scope`'s rows (null until first read), and how to change them; a change of `resets` reads the table again. */
export function useGatesTable(scope: Scope, resets = 0) {
  const [listings, setListings] = useState<Readonly<Record<string, Listing>>>({});
  const [error, setError] = useState<{ readonly scope: Scope; readonly why: string } | null>(null);
  const shown = useRef(scope);

  const request = useCallback(async (of: Scope, set?: Readonly<Record<string, string>>) => {
    const url = urlFor(of);
    if (!url) return;
    try {
      const listing = await ask(url(set), set ? 'POST' : 'GET');
      setListings((was) => ({ ...was, [keyOf(of)]: listing }));
      if (set) setError(null);
    } catch (e) {
      setError({ scope: of, why: `${of ?? 'all repos'}: ${(e as Error).message}` });
    }
    // The scope switched to meanwhile shows the other's rows: inherited, or who differs.
    if (set && shown.current !== of) void request(shown.current);
  }, []);

  useEffect(() => {
    shown.current = scope;
    void request(scope);
    // Who differs, and which repositories there are, come with the machine's.
    if (scope !== null) void request(null);
  }, [request, scope, resets]);

  return {
    rows: SNAPSHOT ? BUILT_IN_GATES : listings[keyOf(scope)]?.rows ?? null,
    tenants: listings['']?.tenants ?? [],
    readOnly: SNAPSHOT,
    error: error && error.scope === scope ? error.why : null,
    /** Switches a gate `on` or `off`, or sets a row's value, as `skulkr gates` takes it. */
    edit: (row: string, value: string) => void request(scope, { [queryKey(row)]: value }),
    /** Clears a row, back to what lies behind it. */
    unset: (row: string) => void request(scope, { unset: queryKey(row) }),
  };
}
