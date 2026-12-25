/** The agents table as the Agents tab edits it: the machine's or one repository's own rows, read from and set at the dev
 *  server (`skulkr agents --json`), with the edits not yet answered laid over what it last said. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { SNAPSHOT, agentsUrlFor, tenantAgentsUrlFor, type SettingsUrl } from '@dash/dataSource';
import type { Scope } from './ScopeSwitch';
import { AGENT_DEFAULTS, AGENT_STAGES } from './agentRows';

/** What runs a stage: a harness, and a model and effort, null for the harness's own default. */
export interface AgentChoice {
  readonly harness: string;
  readonly model: string | null;
  readonly effort: string | null;
  /** In a stored row, the fields its file sets, and what its model and effort would follow otherwise. */
  readonly set?: readonly string[];
  readonly inherits?: { readonly model: string | null; readonly effort: string | null };
}
/** A stage's row, delve's as its sources. */
export type AgentCells = AgentChoice | { readonly sources: readonly AgentChoice[] };
/** A row as listed: `stored` where the scope's own file sets it, and in a repository's scope the machine's row beside it. */
export type ListedRow = AgentCells & { readonly stage: string; readonly stored: boolean; readonly machine?: AgentCells };

/** A Claude account signed in on the machine: its config directory, and its label. */
export interface Account { readonly dir: string; readonly label: string }

interface Listing {
  readonly rows: readonly ListedRow[];
  readonly tenants?: readonly { readonly name: string; readonly stages: readonly string[]; readonly account?: string | null }[];
  /** The accounts there are to pick, the one the scope's own file sets, and in a repository's scope the machine's; none
   *  from a server older than them. */
  readonly accounts?: readonly Account[];
  readonly account?: string | null;
  readonly machineAccount?: string | null;
  /** The account drains run under where none is set, the dashboard's; none from a server older than it. */
  readonly drainAccount?: string | null;
}

/** What hands a model or effort back to the table behind it, as `skulkr agents set` takes it. */
export const INHERIT = 'inherit';

/** Whether `r`'s `field` follows the table behind it: any in a row not stored, else one its file leaves out. */
export const isFollowing = (r: AgentChoice, field: 'model' | 'effort'): boolean => !r.set?.includes(field);

/** What `r`'s `field` runs as when it follows the table behind it. */
export const followedOf = (r: AgentChoice, field: 'model' | 'effort'): string | null => (r.inherits ? r.inherits[field] : r[field]);

/** What an edit sets: a stage's harness, model, or effort (a delve source's by its harness; a model or effort `INHERIT`
 *  hands back), or delve's sources. */
export type AgentEdit = { readonly stage: string } & Readonly<Partial<Record<'harness' | 'model' | 'effort' | 'sources', string>>>;

interface Pending { readonly id: number; readonly scope: Scope; readonly edit: AgentEdit | { readonly unset: string } | { readonly account: string }; readonly timer?: ReturnType<typeof setTimeout> }

/** How long a typed model waits for the next keystroke before it is sent. */
export const TYPED_MS = 800;

export const sourcesOf = (row: AgentCells): readonly AgentChoice[] => ('sources' in row ? row.sources : [row]);

const urlFor = (scope: Scope): SettingsUrl | null => (scope === null ? agentsUrlFor(import.meta.env.BASE_URL) : tenantAgentsUrlFor(import.meta.env.BASE_URL, scope));
const keyOf = (scope: Scope) => scope ?? '';

/** The built-in table, for a page with no server to ask. */
const BUILT_IN: Listing = {
  rows: [{ stage: 'delve', stored: false, ...AGENT_DEFAULTS.delve }, ...AGENT_STAGES.map(([stage]) => ({ stage, stored: false, ...AGENT_DEFAULTS[stage] }))],
};

let last: Promise<unknown> = Promise.resolve();
/** One request at a time, in the order asked: each change reads its file, sets a row, and writes it whole, and a read
 *  asked for before a change must not answer after it. */
const inTurn = <T,>(ask: () => Promise<T>): Promise<T> => {
  const turn = last.then(ask, ask);
  last = turn.catch(() => {});
  return turn;
};

const ask = (url: string, method: 'GET' | 'POST'): Promise<Listing> => inTurn(async () => {
  const res = await fetch(url, { method, cache: 'no-store' });
  if (!res.ok) throw new Error((await res.text()) || `${res.status}`);
  if (res.headers.get('content-type')?.includes('text/html')) throw new Error('this server does not serve the agents table');
  return (await res.json()) as Listing;
});

/** What `unset` calls the account, beside the stages. */
export const ACCOUNT = 'account';

/** Clears every row of the machine's table, back to built in, and its account: what the prefs dialog's Reset all does to it. */
export const resetMachineAgents = async (): Promise<void> => {
  const url = urlFor(null);
  if (url) await ask(url({ unset: ['delve', ...AGENT_STAGES.map(([stage]) => stage), ACCOUNT].join(',') }), 'POST');
};

/** `row` as `edit` leaves it, as far as the page can tell before the server answers: a source it has no row for, or a
 *  changed harness's model, stays as it was until then. */
const edited = (row: ListedRow, { edit }: Pending): ListedRow => {
  if ('unset' in edit) return edit.unset === row.stage && row.machine ? { ...row.machine, stage: row.stage, stored: false, machine: row.machine } : row;
  if (!('stage' in edit) || edit.stage !== row.stage) return row;
  const set = <T extends AgentChoice>(r: T): T => {
    let next: T = { ...r, set: r.set ?? ['harness'], inherits: r.inherits ?? { model: r.model, effort: r.effort } };
    for (const f of ['model', 'effort'] as const) {
      const to = edit[f];
      if (to === undefined) continue;
      const others = next.set!.filter((x) => x !== f);
      next = to === INHERIT ? { ...next, [f]: next.inherits![f], set: others } : { ...next, [f]: to || null, set: [...others, f] };
    }
    return next;
  };
  if (!('sources' in row)) return { ...set(row), ...(edit.harness ? { harness: edit.harness } : {}), stored: true };
  if (edit.sources) {
    const next = edit.sources.split(',').flatMap((h) => row.sources.find((s) => s.harness === h) ?? []);
    return { ...row, stored: true, sources: next.length === edit.sources.split(',').length ? next : row.sources };
  }
  return { ...row, stored: true, sources: row.sources.map((s) => (s.harness === edit.harness ? set(s) : s)) };
};

/** Whether two typed edits are of one field. */
const sameField = (a: Pending, scope: Scope, edit: AgentEdit) => !!a.timer && a.scope === scope && 'stage' in a.edit && a.edit.stage === edit.stage && a.edit.harness === edit.harness;

/**
 * `scope`'s rows (null until first read), and how to change them. A change of `resets` drops the machine's unsent edits
 * and reads the table again. An edit goes to the scope it was made in, whatever `scope` is by the time it is sent.
 */
export function useAgentsTable(scope: Scope, resets = 0) {
  const [listings, setListings] = useState<Readonly<Record<string, Listing>>>({});
  const [pending, setPending] = useState<readonly Pending[]>([]);
  // The same list, for a handler to read as it is now rather than as last drawn.
  const now = useRef<readonly Pending[]>([]);
  const ids = useRef(0);
  // Why a scope could not be read, shown while it is the one shown; and the last change refused, shown until one of its
  // scope is taken.
  const [unread, setUnread] = useState<Readonly<Record<string, string | null>>>({});
  const [refused, setRefused] = useState<{ readonly scope: Scope; readonly why: string } | null>(null);
  const shown = useRef(scope);
  const change = useCallback((next: (was: readonly Pending[]) => readonly Pending[]) => {
    now.current = next(now.current);
    setPending(now.current);
  }, []);
  /** Forgets the edits still waiting on typing that `which` picks. */
  const drop = useCallback((which: (p: Pending) => boolean) => change((was) => was.filter((p) => {
    if (!p.timer || !which(p)) return true;
    clearTimeout(p.timer);
    return false;
  })), [change]);

  const read = useCallback(async (of: Scope) => {
    const url = urlFor(of);
    if (!url) return;
    try {
      const listing = await ask(url(), 'GET');
      setListings((was) => ({ ...was, [keyOf(of)]: listing }));
      setUnread((was) => ({ ...was, [keyOf(of)]: null }));
    } catch (e) {
      setUnread((was) => ({ ...was, [keyOf(of)]: `${of ?? 'all repos'}: ${(e as Error).message}` }));
    }
  }, []);

  useEffect(() => {
    shown.current = scope;
    void read(scope);
  }, [read, scope]);
  const seen = useRef(resets);
  useEffect(() => {
    if (seen.current === resets) return;
    seen.current = resets;
    drop((p) => p.scope === null);
    void read(null);
    if (scope !== null) void read(scope);
  }, [resets, read, drop, scope]);

  const send = useCallback(async (p: Pending) => {
    try {
      const listing = await ask(urlFor(p.scope)!(p.edit as Record<string, string>), 'POST');
      setListings((was) => ({ ...was, [keyOf(p.scope)]: listing }));
      setRefused((was) => (was?.scope === p.scope ? null : was));
    } catch (e) {
      setRefused({ scope: p.scope, why: `${p.scope ?? 'all repos'}: ${(e as Error).message}` });
      void read(p.scope);
    }
    change((was) => was.filter((x) => x.id !== p.id));
    // The scope switched to was read before this was sent, and shows the other's rows: inherited, or who differs.
    if (shown.current !== p.scope) void read(shown.current);
  }, [change, read]);

  /** Sets a stage's fields. A `typed` one waits for typing to stop. */
  const edit = useCallback((what: AgentEdit, typed = false) => {
    if (!urlFor(scope)) return;
    const id = ++ids.current;
    if (typed) {
      drop((p) => sameField(p, scope, what));
      const timer = setTimeout(() => {
        const sent = { id, scope, edit: what };
        change((was) => was.map((p) => (p.id === id ? sent : p)));
        void send(sent);
      }, TYPED_MS);
      return change((was) => [...was, { id, scope, edit: what, timer }]);
    }
    // A new harness brings its own model, so one half typed for the old harness goes.
    if (what.stage !== 'delve' ? what.harness : what.sources) drop((p) => p.scope === scope && 'stage' in p.edit && p.edit.stage === what.stage);
    const sent = { id, scope, edit: what };
    change((was) => [...was, sent]);
    void send(sent);
  }, [scope, change, drop, send]);

  /** Sets the scope's account to the one at `dir`. */
  const setAccount = useCallback((dir: string) => {
    if (!urlFor(scope)) return;
    const sent = { id: ++ids.current, scope, edit: { account: dir } };
    change((was) => [...was, sent]);
    void send(sent);
  }, [scope, change, send]);

  /** Clears a stage's row, or the account (`ACCOUNT`), back to what lies behind it. */
  const unset = useCallback((stage: string) => {
    if (!urlFor(scope)) return;
    drop((p) => p.scope === scope && 'stage' in p.edit && p.edit.stage === stage);
    const sent = { id: ++ids.current, scope, edit: { unset: stage } };
    change((was) => [...was, sent]);
    void send(sent);
  }, [scope, change, drop, send]);

  const listing = SNAPSHOT ? BUILT_IN : listings[keyOf(scope)];
  const mine = pending.filter((p) => p.scope === scope);
  const account = mine.reduce<string | null>((was, { edit: e }) => ('account' in e ? e.account : 'unset' in e && e.unset === ACCOUNT ? null : was), listing?.account ?? null);
  return {
    /** Null where the server lists none. */
    accounts: listing?.accounts ? { choices: listing.accounts, set: account, machine: listing.machineAccount ?? null, drains: listing.drainAccount ?? null } : null,
    setAccount,
    rows: listing ? listing.rows.map((r) => mine.reduce(edited, r)) : null,
    tenants: listings['']?.tenants ?? [],
    readOnly: SNAPSHOT,
    error: refused?.why ?? unread[keyOf(scope)] ?? null,
    edit, unset,
  };
}
