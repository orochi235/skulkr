/** The prefs store's storage: this browser's, but for the Runs tab's lanes, which are the picked tenant's
 *  (`limits.json`, `skulkr scour lanes`) and go to and come from the dev server. */
import { localStorageAdapter } from '@weasel-js/storage';

/** The prefix the prefs store keeps its records under. */
export const PREFS_PREFIX = 'skulkr.dashboard.prefs.';

/** Each lane pref's record key, by the name `skulkr scour lanes --json` gives it. */
export const LANE_KEYS = {
  delves: `${PREFS_PREFIX}runs.delves`,
  fixRuns: `${PREFS_PREFIX}runs.fixRuns`,
  delveRefill: `${PREFS_PREFIX}runs.delveRefill`,
  fixRefill: `${PREFS_PREFIX}runs.fixRefill`,
  delveSources: `${PREFS_PREFIX}runs.delveSources`,
} as const;

type Lane = keyof typeof LANE_KEYS;
type Change = [key: string, value: unknown];
type LanesUrl = (set?: Readonly<Record<string, number | boolean | string>>) => string;
const listeners = new Set<(changes: Change[]) => void>();
let urlOf: LanesUrl | null = null;

const valueOf = (record: unknown): unknown =>
  record && typeof record === 'object' && 'value' in record ? (record as { value: unknown }).value : record;

/** A lane as the store holds it: the CLI's list of sources as the enum's `claude,codex`. */
const storedOf = (v: unknown): unknown => (Array.isArray(v) ? v.join(',') : v);

const laneAt = (key: string): Lane | undefined => (Object.keys(LANE_KEYS) as Lane[]).find((k) => LANE_KEYS[k] === key);

/** Points the lanes at a tenant's (`lanesUrlFor`), or at none, and reads them from there into the store. */
export const bindLanes = async (url: LanesUrl | null): Promise<void> => {
  urlOf = url;
  if (!url) return;
  try {
    const res = await fetch(url());
    if (!res.ok || urlOf !== url) return;
    const lanes = (await res.json()) as Partial<Record<Lane, unknown>>;
    const changes: Change[] = [];
    for (const lane of Object.keys(LANE_KEYS) as Lane[]) {
      const v = storedOf(lanes[lane]);
      if (v === undefined || valueOf(await localStorageAdapter.get(LANE_KEYS[lane])) === v) continue;
      await localStorageAdapter.set(LANE_KEYS[lane], v);
      changes.push([LANE_KEYS[lane], v]);
    }
    if (changes.length) for (const on of listeners) on(changes);
  } catch {
    // The server is down or old: the prefs show what this browser last saw.
  }
};

export const laneStorage: typeof localStorageAdapter = {
  ...localStorageAdapter,
  set: async (key, value) => {
    await localStorageAdapter.set(key, value);
    const lane = laneAt(key);
    const v = valueOf(value);
    if (lane && urlOf && (typeof v === 'number' || typeof v === 'boolean' || typeof v === 'string')) {
      const res = await fetch(urlOf({ [lane]: v }), { method: 'POST' });
      if (!res.ok) throw new Error(`the ${lane} lane did not change: ${await res.text()}`);
    }
  },
  subscribe: (prefix, on) => {
    const mine = (changes: Change[]) => { const hit = changes.filter(([k]) => k.startsWith(prefix)); if (hit.length) on(hit); };
    listeners.add(mine);
    const stop = localStorageAdapter.subscribe?.(prefix, on);
    return () => { listeners.delete(mine); stop?.(); };
  },
};
