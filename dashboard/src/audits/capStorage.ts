/** The prefs store's storage: this browser's, but for the delve cap, which is the picked tenant's (`limits.json`'s
 *  `delves`) and goes to and comes from the dev server. */
import { localStorageAdapter } from '@weasel-js/storage';

/** The key the prefs store keeps the delve cap under (`saturation.delves`, under the store's prefix). */
export const CAP_KEY = 'skulkr.dashboard.prefs.saturation.delves';

type Change = [key: string, value: unknown];
const listeners = new Set<(changes: Change[]) => void>();
let urlOf: ((n?: number) => string) | null = null;

const valueOf = (record: unknown): unknown =>
  record && typeof record === 'object' && 'value' in record ? (record as { value: unknown }).value : record;

/** Points the cap at a tenant's (`capUrlFor`), or at none, and reads it from there into the store. */
export const bindCap = async (url: ((n?: number) => string) | null): Promise<void> => {
  urlOf = url;
  if (!url) return;
  try {
    const res = await fetch(url());
    if (!res.ok || urlOf !== url) return;
    const { n } = (await res.json()) as { n: number };
    if (!Number.isInteger(n) || valueOf(await localStorageAdapter.get(CAP_KEY)) === n) return;
    await localStorageAdapter.set(CAP_KEY, n);
    for (const on of listeners) on([[CAP_KEY, n]]);
  } catch {
    // The server is down or old: the pref shows what this browser last saw.
  }
};

export const capStorage: typeof localStorageAdapter = {
  ...localStorageAdapter,
  set: async (key, value) => {
    await localStorageAdapter.set(key, value);
    const n = valueOf(value);
    if (key === CAP_KEY && urlOf && Number.isInteger(n)) {
      const res = await fetch(urlOf(n as number), { method: 'POST' });
      if (!res.ok) throw new Error(`the delve cap did not change: ${await res.text()}`);
    }
  },
  subscribe: (prefix, on) => {
    const mine = (changes: Change[]) => { const hit = changes.filter(([k]) => k.startsWith(prefix)); if (hit.length) on(hit); };
    listeners.add(mine);
    const stop = localStorageAdapter.subscribe?.(prefix, on);
    return () => { listeners.delete(mine); stop?.(); };
  },
};
