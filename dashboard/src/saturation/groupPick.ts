/** A group picked on the Scour map: a frame's title band, its pick the frame's node id (`frameIdOf`). */
import { areaTree, joinSegment, leavesOf, segmentsOf, type AreaTreeNode, type TreeArea } from '@dash/audits/areaTree';
import { frameIdOf } from '@dash/audits/auditScene';
import type { FixQueueRow, ListedLedger } from './saturation.types';
import { trackerOf } from './subareaMap';
import { ignoredBy } from './priority';

const PREFIX = frameIdOf('');

/** The group a pick names, or null for an area's pick. */
export const groupNameOf = (pick: string | null): string | null => (pick?.startsWith(PREFIX) ? pick.slice(PREFIX.length) : null);

/** The pick naming group `name`. */
export const groupPickOf = (name: string): string => frameIdOf(name);

const SET = 'areas:';

/** The pick naming every area on the map at once, as Mod+A picks them. */
export const ALL_AREAS_PICK = '*';

/** Every area on a map of `areas`, each as the area that tracks its cell (`shownAs`), once each, in map order. */
export const allMembersOf = (areas: readonly TreeArea[], shownAs: ReadonlyMap<string, string>): string[] =>
  [...new Set(areas.map((a) => trackerOf(a.id, shownAs)))];

/** The areas on that map no pass has read, as {@link allMembersOf} lists them: with no ledger of their own, or one with no
 *  pass yet, its own or carried from the area it was cut from. */
export const unscouredOf = (areas: readonly TreeArea[], shownAs: ReadonlyMap<string, string>, ledgers: readonly ListedLedger[]): string[] => {
  const read = new Set(ledgers.filter((l) => l.id === l.area && (l.occasions > 0 || l.carriedFrom !== undefined)).map((l) => l.area));
  return allMembersOf(areas, shownAs).filter((id) => !read.has(id));
};

/** The pick naming areas `ids` together under `label` (a History row's run over several areas): `areas:<label>:<id>,…`. */
export const areaSetPickOf = (label: string, ids: readonly string[]): string => `${SET}${label.replaceAll(':', ' ')}:${ids.join(',')}`;

/** The pick naming areas `ids` together: one alone by its id, several as a set counting them. */
export const pickOfAreas = (ids: readonly string[], label = `${ids.length} areas`): string => (ids.length === 1 ? ids[0]! : areaSetPickOf(label, ids));

/** The pick naming the unscoured areas `ids` (`unscouredOf`). */
export const unscouredPickOf = (ids: readonly string[]): string => pickOfAreas(ids, `${ids.length} unscoured areas`);

/** The label and areas an `areaSetPickOf` pick names, or null for any other pick. */
export const areaSetOf = (pick: string | null): { label: string; members: string[] } | null => {
  if (!pick?.startsWith(SET)) return null;
  const rest = pick.slice(SET.length);
  const at = rest.indexOf(':');
  return at < 0 ? null : { label: rest.slice(0, at), members: rest.slice(at + 1).split(',').filter(Boolean) };
};

const frameIn = (nodes: readonly AreaTreeNode[], name: string): AreaTreeNode | null => {
  for (const n of nodes) {
    if (n.kind !== 'frame') continue;
    if (n.name === name) return n;
    const inner = frameIn(n.children, name);
    if (inner) return inner;
  }
  return null;
};

/** The areas group `name` holds on a map of `areas` nested as the map nests them (by name, else id), each as the area
 *  that tracks its cell (`shownAs`), once each, in map order; empty where no frame has that name. */
export const groupMembersOf = (name: string, areas: readonly TreeArea[], shownAs: ReadonlyMap<string, string>): string[] => {
  const frame = frameIn(areaTree(areas), name);
  return frame ? [...new Set(leavesOf([frame]).map((id) => trackerOf(id, shownAs)))] : [];
};

/** Where a pick naming an area by an id it no longer has goes: the same pick by its id now, under `former` (the listing's
 *  `formerIds`, every id scour's rename table has retired); null for a pick with no such id. An id in `live` is an
 *  area's own, whatever the table says. */
export const renamedPickOf = (pick: string | null, former: Readonly<Record<string, string>>, live: ReadonlySet<string>): string | null => {
  const now = (id: string) => (!live.has(id) && Object.hasOwn(former, id) ? former[id]! : id);
  const set = areaSetOf(pick);
  if (set) return set.members.some((id) => now(id) !== id) ? areaSetPickOf(set.label, [...new Set(set.members.map(now))]) : null;
  return pick !== null && now(pick) !== pick ? now(pick) : null;
};

/** Where a pick of `id` goes once `id` is no cell of the map (`areas`, with `shownAs`) and a carry moved its ledger
 *  into other areas: its one part, else the deepest cell or group frame its parts' ids share; null for an id still on
 *  the map, a group's pick, or one nothing was carried from. An area scour still has (`live`) stays picked though the map
 *  shows no cell by its id: that is the map's names out of step, not the area gone. */
export const carriedPickOf = (id: string, ledgers: readonly ListedLedger[], areas: readonly TreeArea[], shownAs: ReadonlyMap<string, string>, live: ReadonlySet<string> = new Set()): string | null => {
  if (groupNameOf(id) !== null || live.has(id) || areas.some((a) => a.id === id) || shownAs.has(id)) return null;
  const parts = ledgers.filter((l) => l.carriedFrom === id && l.id === l.area).map((l) => l.id);
  if (parts.length <= 1) return parts[0] ?? null;
  const segs = parts.map(segmentsOf);
  let common = 0;
  while (segs.every((p) => p[common] !== undefined && p[common] === segs[0]![common])) common++;
  for (let k = common; k > 0; k--) {
    const name = segs[0]!.slice(0, k).reduce(joinSegment, '');
    if (areas.some((a) => a.id === name)) return name;
    if (groupMembersOf(name, areas, shownAs).length) return groupPickOf(name);
  }
  return parts[0]!;
};

/** How many of `members` are ignored (tier `off`): none, some, or all. */
export const ignoredOf = (members: readonly string[], tiers: Readonly<Record<string, string>>): 'none' | 'some' | 'all' => {
  const off = members.filter((id) => ignoredBy(tiers[id])).length;
  return off === 0 ? 'none' : off === members.length ? 'all' : 'some';
};

/** An area's computed id and the partition area it was cut from, where either is not its id, as `scour ls --json`'s
 *  `computedIds` gives them (`computedIdsFor` in `src/scourIds.mjs`). */
export type ComputedIds = Readonly<Record<string, { readonly slot: string; readonly partition: string }>>;

const under = (prefix: string, id: string) => id === prefix || id.startsWith(`${prefix}.`);

/** Whether a tier rule on `prefix` reaches area `id`, as the CLI's tiers (`src/tiers.mjs`) read it: under it at a dot by
 *  its id, its computed id, or the partition area it was cut from (`computed`). */
export const tierCovers = (prefix: string, id: string, computed: ComputedIds = {}): boolean => {
  const c = computed[id];
  return under(prefix, id) || (c !== undefined && (under(prefix, c.slot) || under(prefix, c.partition)));
};

/** The tier rules setting group `name` to one level sets: the group's name as a prefix where it covers every member (so
 *  an area added under it later gets it too; the CLI clears that part, priority or stance, of the members' rules under it), else
 *  each member. A renamed part is reached through `computed`, the rename table. */
export const tierTargetsOf = (name: string, members: readonly string[], computed: ComputedIds = {}): string[] =>
  members.length > 0 && members.every((id) => tierCovers(name, id, computed)) ? [name] : [...members];

/** Of `members`, those a group's Scour and Fix buttons bump: in the delve queue and not delving, in its order; and with
 *  open defects and not fixing, in the fix queue's order, then the rest. */
export const groupBumpsOf = (members: readonly string[], ledgers: readonly ListedLedger[], queue: readonly string[], fixQueue: readonly FixQueueRow[]) => {
  const byId = new Map(ledgers.filter((l) => l.id === l.area).map((l) => [l.area, l]));
  const busy = (id: string, fix: boolean) => { const r = byId.get(id)?.running; return r ? (r.does === 'fix') === fix : false; };
  const inGroup = new Set(members);
  const delve = queue.filter((id) => inGroup.has(id) && !busy(id, false));
  const open = members.filter((id) => (byId.get(id)?.counts.open ?? 0) > 0 && !busy(id, true));
  const fixOrder = fixQueue.map((r) => r.area);
  const rank = (id: string) => { const at = fixOrder.indexOf(id); return at < 0 ? Number.MAX_SAFE_INTEGER : at; };
  return { delve, fix: [...open].sort((a, b) => rank(a) - rank(b)) };
};
