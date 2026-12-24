import type { TierLevel } from './saturation/priority';
import { AGENTS_PATH, GATES_PATH, QUOTA_PATH, TENANTS_PATH, tenantAgentsPath, tenantAreaPath, tenantFilesPath, tenantOpenPath, tenantLedgerPath, tenantCategoriesPath, tenantWhyPath, tenantSaturationPath, tenantEventsPath, tenantScourEventsPath, tenantMapPath, tenantPinPath, tenantBumpPath, tenantRunPath, tenantRulePath, tenantTierPath, tenantLanesPath, tenantGatesPath, tenantTailPath, tenantLogPath } from '@shared/routes';
import type { QueueKind } from './saturation/saturation.types';

/**
 * Whether this build reads a snapshot written by `scripts/snapshot.mjs` instead of the dev server: static files a
 * plain host can serve, one per area, since it cannot answer the dev server's `?id=`.
 */
export const SNAPSHOT = import.meta.env.VITE_SKULKR_SNAPSHOT === '1';

const enc = encodeURIComponent;

/** Where the page reads the tenants, under the app's base path. */
export const tenantsUrl = (base: string): string => (SNAPSHOT ? `${base}snapshot/tenants.json` : `${base}${TENANTS_PATH}`);

/** Where it reads tenant `name`'s audit map. */
export const mapUrl = (base: string, name: string): string =>
  SNAPSHOT ? `${base}snapshot/${enc(name)}/map.json` : `${base}${tenantMapPath(name)}`;

/** Where it reads one area's defects in tenant `name`. */
export const areaUrlFor = (base: string, name: string) => (id: string): string =>
  SNAPSHOT ? `${base}snapshot/${enc(name)}/area/${enc(id)}.json` : `${base}${tenantAreaPath(name)}?id=${enc(id)}`;

/** Where it reads one area's source files in tenant `name`; null for a snapshot, which keeps none. */
export const filesUrlFor = (base: string, name: string): ((id: string) => string) | null =>
  SNAPSHOT ? null : (id) => `${base}${tenantFilesPath(name)}?id=${enc(id)}`;

/** Where a POST opens one file of tenant `name`'s repository in the editor; null for a snapshot. */
export const openUrlFor = (base: string, name: string): ((path: string, line?: number | null) => string) | null =>
  SNAPSHOT ? null : (path, line) => `${base}${tenantOpenPath(name)}?path=${enc(path)}${line ? `&line=${line}` : ''}`;

/** Where the page reads an area's files and opens one in tenant `name`; null for a snapshot. */
export const areaFilesUrlsFor = (base: string, name: string): { files: (id: string) => string; open: (path: string, line?: number | null) => string } | null => {
  const files = filesUrlFor(base, name);
  const open = openUrlFor(base, name);
  return files && open ? { files, open } : null;
};

/** Where a POST pins or unpins one area in tenant `name`; null for a snapshot, which pins nothing. */
export const pinUrlFor = (base: string, name: string): ((id: string, on: boolean) => string) | null =>
  SNAPSHOT ? null : (id, on) => `${base}${tenantPinPath(name)}?id=${enc(id)}&on=${on ? 1 : 0}`;

/** Where a POST bumps areas, in order, to the head of tenant `name`'s delve or fix queue, those in `keep` only holding
 *  their place, unmarked; null for a snapshot. */
export const bumpUrlFor = (base: string, name: string): ((ids: readonly string[], queue: 'delve' | 'fix', keep?: readonly string[], below?: boolean) => string) | null =>
  SNAPSHOT ? null : (ids, queue, keep = [], below = false) => `${base}${tenantBumpPath(name)}?${[...ids.map((id) => `id=${enc(id)}`), ...keep.map((id) => `keep=${enc(id)}`)].join('&')}&queue=${queue}${below ? '&below=on' : ''}`;

/** Where a POST sets the areas above one of tenant `name`'s queues' cuts; null for a snapshot. */
export const runUrlFor = (base: string, name: string): ((ids: readonly string[], queue: QueueKind) => string) | null =>
  SNAPSHOT ? null : (ids, queue) => `${base}${tenantRunPath(name)}?${[...ids.map((id) => `id=${enc(id)}`), `queue=${queue}`].join('&')}`;

/** Where a POST rules on `ids` of `area` in tenant `name` (`skulkr scour rule`); null for a snapshot. */
export const ruleUrlFor = (base: string, name: string): ((area: string, ids: readonly string[], ruling: string, why: string, where: string | null) => string) | null =>
  SNAPSHOT ? null : (area, ids, ruling, why, where) => `${base}${tenantRulePath(name)}?area=${enc(area)}&${ids.map((id) => `id=${enc(id)}`).join('&')}&ruling=${enc(ruling)}&why=${enc(why)}${where ? `&in=${enc(where)}` : ''}`;

/** Where a POST sets one area's priority, or `off`, in tenant `name`; null for a snapshot. */
export const tierUrlFor = (base: string, name: string): ((id: string, tier: TierLevel) => string) | null =>
  SNAPSHOT ? null : (id, tier) => `${base}${tenantTierPath(name)}?id=${enc(id)}&tier=${tier}`;

/** A tenant's settings read at `url`, or with `set` set by a POST, a flag as `on` or `off`. */
export type SettingsUrl = (set?: Readonly<Record<string, number | boolean | string>>) => string;
const settingsUrlAt = (url: string): SettingsUrl => (set) =>
  `${url}${set ? `?${Object.entries(set).map(([k, v]) => `${k}=${typeof v === 'boolean' ? (v ? 'on' : 'off') : enc(String(v))}`).join('&')}` : ''}`;

/** Where tenant `name`'s drains' lanes are read and set; null for a snapshot. */
export const lanesUrlFor = (base: string, name: string): SettingsUrl | null => (SNAPSHOT ? null : settingsUrlAt(`${base}${tenantLanesPath(name)}`));

/** Where the agents table, the machine's for every tenant, is read and set; null for a snapshot. */
export const agentsUrlFor = (base: string): SettingsUrl | null => (SNAPSHOT ? null : settingsUrlAt(`${base}${AGENTS_PATH}`));

/** Where each account's limits are read, or with `resume`, where a POST clears that account's hold; null for a snapshot. */
export const quotaUrlFor = (base: string): ((resume?: string) => string) | null =>
  SNAPSHOT ? null : (resume) => `${base}${QUOTA_PATH}${resume === undefined ? '' : `?resume=${enc(resume)}`}`;

/** Where tenant `name`'s own rows over the agents table are read and set; null for a snapshot. */
export const tenantAgentsUrlFor = (base: string, name: string): SettingsUrl | null => (SNAPSHOT ? null : settingsUrlAt(`${base}${tenantAgentsPath(name)}`));

/** Where the gates table, the machine's for every tenant, is read and set; null for a snapshot. */
export const machineGatesUrlFor = (base: string): SettingsUrl | null => (SNAPSHOT ? null : settingsUrlAt(`${base}${GATES_PATH}`));

/** Where tenant `name`'s own rows over the gates table are read and set; null for a snapshot. */
export const gatesUrlFor = (base: string, name: string): SettingsUrl | null => (SNAPSHOT ? null : settingsUrlAt(`${base}${tenantGatesPath(name)}`));


/** Where it reads the end of an area's newest job log in the running round; null for a snapshot, which has none. */
export const tailUrlFor = (base: string, name: string): ((id: string) => string) | null =>
  SNAPSHOT ? null : (id) => `${base}${tenantTailPath(name)}?id=${enc(id)}`;

/** Where it reads the end of the running round's log; null for a snapshot, which has none. */
export const logUrlFor = (base: string, name: string): string | null => (SNAPSHOT ? null : `${base}${tenantLogPath(name)}`);

/** Where the dev server pushes tenant `name`'s map as it changes; null for a snapshot, which never changes. */
export const eventsUrlFor = (base: string, name: string): string | null => (SNAPSHOT ? null : `${base}${tenantEventsPath(name)}`);

/** Where the dev server says tenant `name`'s scour listing changed; null for a snapshot, which never changes. */
export const scourEventsUrlFor = (base: string, name: string): string | null => (SNAPSHOT ? null : `${base}${tenantScourEventsPath(name)}`);

/** Where it reads tenant `name`'s saturation ledgers. */
export const saturationUrl = (base: string, name: string): string =>
  SNAPSHOT ? `${base}snapshot/${enc(name)}/saturation.json` : `${base}${tenantSaturationPath(name)}`;

/** Where it reads tenant `name`'s defect categories; null for a snapshot, which keeps none. */
export const categoriesUrlFor = (base: string, name: string): string | null => (SNAPSHOT ? null : `${base}${tenantCategoriesPath(name)}`);

/** Where it reads ledgers of tenant `name` whole, by id; null for a snapshot, whose listing holds them whole already. */
export const ledgerUrlFor = (base: string, name: string): ((ids: readonly string[]) => string) | null =>
  SNAPSHOT ? null : (ids) => `${base}${tenantLedgerPath(name)}?${ids.map((id) => `id=${enc(id)}`).join('&')}`;

/** Where it asks why split or carry `row` of tenant `name` moved what it did, for a line recorded without it; null for a
 *  snapshot. */
export const whyUrlFor = (base: string, name: string): ((row: { area: string; commit: string; when: string; files: readonly string[] }) => string) | null =>
  SNAPSHOT ? null : (r) => `${base}${tenantWhyPath(name)}?${[`area=${enc(r.area)}`, `commit=${enc(r.commit)}`, `when=${enc(r.when)}`, ...r.files.map((f) => `file=${enc(f)}`)].join('&')}`;
