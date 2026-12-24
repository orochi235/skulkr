/** What the Scour page's context menu acts on and what each of its actions takes (dashboard/README.md "The menu"). */
import type { FixQueueRow, ListedLedger } from './saturation.types';
import { groupBumpsOf, ignoredOf } from './groupPick';
import { ignoredBy, priorityOf } from './priority';
import { delvingOf } from './queueCut';

/** The attributes marking a row or card as standing for several areas, `pick` what a click on it picks. A name marks
 *  itself with `data-area` (`AreaName`), so a row naming one area needs neither. */
export const areasMark = (ids: readonly string[], pick?: string) => ({ 'data-areas': ids.join(','), ...(pick === undefined ? {} : { 'data-pick': pick }) });

const ROW = 'li, tr, [role="option"], [role="row"], [role="treeitem"]';
/** What keeps the browser's own menu: a field's, a link's. */
const NATIVE = 'input, textarea, select, a[href], [contenteditable="true"]';

/** The areas named where a right-click landed: those the nearest marked row or card stands for (`areasMark`), else the
 *  name under it, else the names in its row; null where nothing names one, or the browser's own menu is wanted. */
export const areasUnder = (el: Element): { ids: string[]; pick: string | null } | null => {
  if (el.closest(NATIVE)) return null;
  const marked = el.closest<HTMLElement>('[data-areas]');
  if (marked) {
    const ids = marked.dataset.areas!.split(',').filter(Boolean);
    return ids.length ? { ids, pick: marked.dataset.pick ?? null } : null;
  }
  const named = el.closest<HTMLElement>('[data-area]');
  if (named) return { ids: [named.dataset.area!], pick: null };
  const ids = [...(el.closest(ROW)?.querySelectorAll<HTMLElement>('[data-area]') ?? [])].map((x) => x.dataset.area!);
  return ids.length ? { ids: [...new Set(ids)], pick: null } : null;
};

/** `names` as areas: an area itself (`known`), a group its members, and a name that is neither (a set-aside ledger's) none. */
export const resolveAreas = (names: readonly string[], known: ReadonlySet<string>, membersOf: (group: string) => readonly string[]): string[] =>
  [...new Set(names.flatMap((n) => (known.has(n) ? [n] : membersOf(n))))];

/** The areas a menu opened on `hit` acts on: the whole selection where all of `hit` is in it, which `keeps` it, else `hit`. */
export const menuTargetsOf = (hit: readonly string[], selected: readonly string[]): { ids: readonly string[]; keeps: boolean } =>
  hit.every((id) => selected.includes(id)) ? { ids: selected, keeps: true } : { ids: hit, keeps: false };

export interface AreaMenuState {
  readonly ledgers: readonly ListedLedger[];
  /** The delve queue, how many of its first a live run has planned, and the areas above its cut. */
  readonly queue: readonly string[]; readonly planned: number; readonly cut: readonly string[];
  readonly fixQueue: readonly FixQueueRow[];
  readonly tiers: Readonly<Record<string, string>>;
}

/** The areas an action takes of those it was asked for; `off` says why where it takes none. */
export interface AreaAction { readonly ids: readonly string[]; readonly off: string | null }

export interface AreaActions {
  readonly delve: AreaAction; readonly fix: AreaAction; readonly run: AreaAction;
  /** The areas' one priority, or null where they differ. */
  readonly priority: number | null;
  readonly ignored: 'none' | 'some' | 'all';
}

/** What each of the menu's actions would do to areas `ids`. */
export const areaActionsOf = (ids: readonly string[], { ledgers, queue, planned, cut, fixQueue, tiers }: AreaMenuState): AreaActions => {
  const byId = new Map(ledgers.filter((l) => l.id === l.area).map((l) => [l.area, l]));
  const bumps = groupBumpsOf(ids, ledgers, queue, fixQueue);
  const ahead = new Set(queue.slice(0, planned));
  const delving = (id: string) => delvingOf(byId.get(id)?.running);
  const runOff = (id: string) => (delving(id) ? 'Delving now' : ignoredBy(tiers[id]) ? 'Ignored' : ahead.has(id) || cut.includes(id) ? 'Already set to run' : null);
  const one = ids.length === 1 ? ids[0]! : null;
  const action = (takes: readonly string[], alone: (id: string) => string, several: string): AreaAction =>
    ({ ids: takes, off: takes.length ? null : one !== null ? alone(one) : several });
  const levels = new Set(ids.map((id) => priorityOf(tiers[id])));
  return {
    delve: action(bumps.delve, (id) => (delving(id) ? 'Delving now' : `Not in the delve queue${byId.get(id)?.stopped ? `: ${byId.get(id)!.stopped}` : ''}`), 'None of them is waiting in the delve queue'),
    fix: action(bumps.fix, (id) => (byId.get(id)?.running?.does === 'fix' ? 'Fixing now' : 'No open defects to fix'), 'None of them has open defects waiting for a fix'),
    run: action(ids.filter((id) => runOff(id) === null), (id) => runOff(id)!, 'Each is delving, ignored, or already set to run'),
    priority: levels.size === 1 ? [...levels][0]! : null,
    ignored: ignoredOf(ids, tiers),
  };
};

/** How many of `of` areas an action takes, where that is some and not all. */
export const countText = ({ ids }: AreaAction, of: number): string | undefined => (ids.length > 0 && ids.length < of ? `${ids.length} of ${of}` : undefined);
