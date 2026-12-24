/** The prefs store's storage: this browser's, the maps' own kept by repository (`repoStorage`), but for the settings the server holds, which go to and come from the dev
 *  server: the tenant's Runs tab lanes (`limits.json`, `skulkr scour lanes`). A reset sends the tab's default there too. */
import { prefLeafAt, prefStoredReset, type PrefGroup } from '@weasel-js/prefs';
import { localStorageAdapter } from '@weasel-js/storage';
import type { SettingsUrl } from '@dash/dataSource';
import { PREFS_PREFIX, repoStorage } from './repoStorage';

type Value = number | boolean | string;
type Json = Record<string, unknown>;

/** A pref the tenant holds: its record key, its value in what the CLI's `--json` prints, and the query that sets it. */
interface TenantPref {
  readonly key: string;
  readonly read: (json: Json) => Value | undefined;
  readonly write: (v: Value) => Readonly<Record<string, Value>>;
}

const isValue = (v: unknown): v is Value => typeof v === 'number' || typeof v === 'boolean' || typeof v === 'string';

/** A pref read and set under the same name. */
const same = (path: string, name: string): TenantPref => ({
  key: `${PREFS_PREFIX}${path}`,
  read: (json) => { const v = json[name]; return isValue(v) ? v : undefined; },
  write: (v) => ({ [name]: v }),
});

/** Each lane pref, by the name `skulkr scour lanes --json` gives it. */
export const LANE_PREFS: readonly TenantPref[] = ['delves', 'fixRuns', 'delveRefill', 'fixRefill'].map((n) => same(`runs.${n}`, n));

type Change = [key: string, value: unknown];
const listeners = new Set<(changes: Change[]) => void>();

/** Where each group of tenant prefs is read and set now, by its first key; none for a snapshot or no tenant. */
const bound = new Map<readonly TenantPref[], SettingsUrl | null>();

const valueOf = (record: unknown): unknown =>
  record && typeof record === 'object' && 'value' in record ? (record as { value: unknown }).value : record;

const groupOf = (key: string): [readonly TenantPref[], TenantPref] | undefined => {
  for (const prefs of [LANE_PREFS]) {
    const pref = prefs.find((p) => p.key === key);
    if (pref) return [prefs, pref];
  }
  return undefined;
};

/** Points `prefs` at a tenant's (`lanesUrlFor`), or at none, and reads them from there into the store. */
const bindTo = async (prefs: readonly TenantPref[], url: SettingsUrl | null): Promise<void> => {
  bound.set(prefs, url);
  if (!url) return;
  try {
    const res = await fetch(url());
    if (!res.ok || bound.get(prefs) !== url) return;
    const json = (await res.json()) as Json;
    const changes: Change[] = [];
    for (const pref of prefs) {
      const v = pref.read(json);
      if (v === undefined || valueOf(await localStorageAdapter.get(pref.key)) === v) continue;
      await localStorageAdapter.set(pref.key, v);
      changes.push([pref.key, v]);
    }
    if (changes.length) for (const on of listeners) on(changes);
  } catch {
    // The server is down or old: the prefs show what this browser last saw.
  }
};

/** Points the Runs tab's lanes at a tenant's, or at none. */
export const bindLanes = (url: SettingsUrl | null): Promise<void> => bindTo(LANE_PREFS, url);

/** Sends `v`, `key`'s new value, to the tenant holding it, if one does; refused, reads the tenant's back and throws. */
const send = async (key: string, v: unknown): Promise<void> => {
  const hit = groupOf(key);
  const url = hit && bound.get(hit[0]);
  if (!hit || !url || !isValue(v)) return;
  const res = await fetch(url(hit[1].write(v)), { method: 'POST' });
  if (!res.ok) {
    // Refused: read back what the tenant holds, so the tab shows it.
    void bindTo(hit[0], url);
    throw new Error(`${key.slice(PREFS_PREFIX.length)} did not change: ${await res.text()}`);
  }
};

/** The prefs store's storage for `schema`: a tenant pref's change goes to the tenant, and a reset, which deletes its
 *  record, sends the schema's default, so the tenant does not keep the value the tab no longer shows. */
export const createTenantStorage = (schema: PrefGroup): typeof localStorageAdapter => ({
  ...repoStorage,
  set: async (key, value) => {
    await repoStorage.set(key, value);
    await send(key, valueOf(value));
  },
  delete: async (key) => {
    await repoStorage.delete(key);
    const leaf = prefLeafAt(schema, key.slice(PREFS_PREFIX.length));
    if (leaf) await send(key, prefStoredReset(leaf));
  },
  subscribe: (prefix, on) => {
    const mine = (changes: Change[]) => { const hit = changes.filter(([k]) => k.startsWith(prefix)); if (hit.length) on(hit); };
    listeners.add(mine);
    const stop = repoStorage.subscribe?.(prefix, on);
    return () => { listeners.delete(mine); stop?.(); };
  },
});
