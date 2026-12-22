/** The prefs store's storage: this browser's, but for the settings the server holds, which go to and come from the dev
 *  server: the tenant's Runs tab lanes (`limits.json`, `skulkr scour lanes`) and Stop gates tab (`stops.json`, `skulkr
 *  scour gates`), and the machine's Agents tab (the agents table, `skulkr agents`). A reset sends the tab's default
 *  there too. */
import { prefLeafAt, prefStoredReset, type PrefGroup } from '@weasel-js/prefs';
import { localStorageAdapter } from '@weasel-js/storage';
import type { SettingsUrl } from '@dash/dataSource';
import { AGENT_STAGES, HARNESSES } from './agentRows';

/** The prefix the prefs store keeps its records under. */
export const PREFS_PREFIX = 'skulkr.dashboard.prefs.';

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

interface ListedRow { stage: string; harness?: string; model?: string | null; effort?: string | null; sources?: readonly { harness: string; model: string | null; effort: string | null }[] }
const rowIn = (json: Json, stage: string): ListedRow | undefined => (Array.isArray(json.rows) ? (json.rows as ListedRow[]).find((r) => r.stage === stage) : undefined);

/** A stage's harness, model, or effort, as `skulkr agents --json` lists it: a model or effort the harness picks reads ''. */
const agentField = (stage: string, field: 'harness' | 'model' | 'effort'): TenantPref => ({
  key: `${PREFS_PREFIX}agents.${stage}.${field}`,
  read: (json) => { const r = rowIn(json, stage); return r && field in r ? (r[field] ?? '') : undefined; },
  write: (v) => ({ stage, [field]: v }),
});

/** A delve source's model or effort: unread, and so left as it is, while that harness is not a source. */
const sourceField = (harness: string, field: 'model' | 'effort'): TenantPref => ({
  key: `${PREFS_PREFIX}agents.delve.${harness}${field === 'model' ? 'Model' : 'Effort'}`,
  read: (json) => { const s = rowIn(json, 'delve')?.sources?.find((x) => x.harness === harness); return s ? (s[field] ?? '') : undefined; },
  write: (v) => ({ stage: 'delve', harness, [field]: v }),
});

/** Each Agents pref: delve's sources and each source's model and effort, then every other stage's harness, model, and effort. */
export const AGENT_PREFS: readonly TenantPref[] = [
  {
    key: `${PREFS_PREFIX}agents.delve.sources`,
    read: (json) => rowIn(json, 'delve')?.sources?.map((s) => s.harness).join(','),
    write: (v) => ({ stage: 'delve', sources: v }),
  },
  ...HARNESSES.flatMap((h) => [sourceField(h, 'model'), sourceField(h, 'effort')]),
  ...AGENT_STAGES.flatMap(([stage]) => (['harness', 'model', 'effort'] as const).map((f) => agentField(stage, f))),
];

/** A gate's switch: on unless `scour gates --json` lists it in `off`. */
const switchOf = (gate: string): TenantPref => ({
  key: `${PREFS_PREFIX}gates.${gate}.on`,
  read: (json) => (Array.isArray(json.off) ? !json.off.includes(gate) : undefined),
  write: (v) => ({ [gate]: v ? 'on' : 'off' }),
});

const positive = (v: unknown): number | undefined => (typeof v === 'number' && v > 0 ? v : undefined);

/** Each Stop gates pref: a switch and threshold per gate, the next-new chance and found share in percent and the price as a multiple of
 *  the going rate (a limit set in dollars is left as the tab last showed it), then how many must trip and the passes. */
export const GATE_PREFS: readonly TenantPref[] = [
  ...['unseen', 'new', 'price', 'yield', 'found', 'seen'].map(switchOf),
  same('gates.unseen.at', 'unseen'),
  { key: `${PREFS_PREFIX}gates.new.at`, read: (j) => { const v = positive(j.new); return v === undefined ? undefined : Math.round(v * 100); }, write: (v) => ({ new: Number(v) / 100 }) },
  {
    key: `${PREFS_PREFIX}gates.price.at`,
    read: (j) => (j.price && typeof j.price === 'object' ? positive((j.price as { times?: unknown }).times) : undefined),
    write: (v) => ({ price: `${v}x` }),
  },
  same('gates.yield.at', 'yield'),
  { key: `${PREFS_PREFIX}gates.found.at`, read: (j) => { const v = positive(j.found); return v === undefined ? undefined : Math.round(v * 100); }, write: (v) => ({ found: Number(v) / 100 }) },
  { key: `${PREFS_PREFIX}gates.seen.at`, read: (j) => positive(j.seen), write: (v) => ({ seen: v }) },
  same('gates.need', 'need'), same('gates.min', 'min'), same('gates.max', 'max'),
  { key: `${PREFS_PREFIX}gates.perDelve`, read: (j) => (typeof j.perDelve === 'number' ? j.perDelve : undefined), write: (v) => ({ 'per-delve': v }) },
];

type Change = [key: string, value: unknown];
const listeners = new Set<(changes: Change[]) => void>();

/** Where each group of tenant prefs is read and set now, by its first key; none for a snapshot or no tenant. */
const bound = new Map<readonly TenantPref[], SettingsUrl | null>();

const valueOf = (record: unknown): unknown =>
  record && typeof record === 'object' && 'value' in record ? (record as { value: unknown }).value : record;

const groupOf = (key: string): [readonly TenantPref[], TenantPref] | undefined => {
  for (const prefs of [LANE_PREFS, GATE_PREFS, AGENT_PREFS]) {
    const pref = prefs.find((p) => p.key === key);
    if (pref) return [prefs, pref];
  }
  return undefined;
};

/** Points `prefs` at a tenant's (`lanesUrlFor`, `gatesUrlFor`), or at none, and reads them from there into the store. */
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

/** Points the Stop gates tab at a tenant's, or at none. */
export const bindGates = (url: SettingsUrl | null): Promise<void> => bindTo(GATE_PREFS, url);

/** Points the Agents tab at the server's agents table, or at none. */
export const bindAgents = (url: SettingsUrl | null): Promise<void> => bindTo(AGENT_PREFS, url);

/** How long a typed model waits for the next keystroke before it is sent. */
export const TYPED_MS = 800;
const typing = new Map<string, ReturnType<typeof setTimeout>>();

/** Whether `key` is a model typed into a field, sent once typing stops rather than per keystroke. */
const isTyped = (key: string): boolean => key.startsWith(`${PREFS_PREFIX}agents.`) && /[mM]odel$/.test(key);

/** Sends `v`, `key`'s new value, to the tenant holding it, if one does; refused, reads the tenant's back and throws.
 *  An agents setting reads the table back either way, since a changed harness brings its own model and effort. */
const sendToTenant = async (key: string, v: unknown): Promise<void> => {
  const hit = groupOf(key);
  const url = hit && bound.get(hit[0]);
  if (!hit || !url || !isValue(v)) return;
  const res = await fetch(url(hit[1].write(v)), { method: 'POST' });
  if (!res.ok) {
    // Refused (every gate off, say): read back what the tenant holds, so the tab shows it.
    void bindTo(hit[0], url);
    throw new Error(`${key.slice(PREFS_PREFIX.length)} did not change: ${await res.text()}`);
  }
  if (hit[0] === AGENT_PREFS) void bindTo(AGENT_PREFS, url);
};

/** `sendToTenant`, but a typed model waits for typing to stop; refused, it is logged, and the read-back shows the table's. */
const send = async (key: string, v: unknown): Promise<void> => {
  if (!isTyped(key)) return sendToTenant(key, v);
  clearTimeout(typing.get(key));
  typing.set(key, setTimeout(() => { typing.delete(key); sendToTenant(key, v).catch((e: Error) => console.error(e.message)); }, TYPED_MS));
};

/** The prefs store's storage for `schema`: a tenant pref's change goes to the tenant, and a reset, which deletes its
 *  record, sends the schema's default, so the tenant does not keep the value the tab no longer shows. */
export const createTenantStorage = (schema: PrefGroup): typeof localStorageAdapter => ({
  ...localStorageAdapter,
  set: async (key, value) => {
    await localStorageAdapter.set(key, value);
    await send(key, valueOf(value));
  },
  delete: async (key) => {
    await localStorageAdapter.delete(key);
    const leaf = prefLeafAt(schema, key.slice(PREFS_PREFIX.length));
    if (leaf) await send(key, prefStoredReset(leaf));
  },
  subscribe: (prefix, on) => {
    const mine = (changes: Change[]) => { const hit = changes.filter(([k]) => k.startsWith(prefix)); if (hit.length) on(hit); };
    listeners.add(mine);
    const stop = localStorageAdapter.subscribe?.(prefix, on);
    return () => { listeners.delete(mine); stop?.(); };
  },
});
