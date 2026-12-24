import { useEffect, useMemo, useRef, type MouseEvent, type ReactNode } from 'react';
import { pref } from '@weasel-js/prefs';
import { isApplePlatform } from '@weasel-js/gestures';
import type { Action } from '@weasel-js/routing';
import { useAction, useMenuHost } from '@weasel-js/routing/react';
import { ContextMenuHost } from '@weasel-js/ui/components/Menu';
import { useLatest } from '@weasel-js/react';
import type { BumpArea, BumpQueue, TierArea } from './BumpButtons';
import { ALL_AREAS_PICK, areaSetOf, groupNameOf, pickOfAreas, tierTargetsOf, unscouredPickOf, type ComputedIds } from './groupPick';
import { icon } from '@dash/icons.gen';
import { PRIORITIES, type TierLevel } from './priority';
import { areaActionsOf, areasUnder, countText, menuTargetsOf, resolveAreas, type AreaAction, type AreaActions, type AreaMenuState } from './areaMenu';

const MENU = 'scour.areas';
const PRIORITY_NAME: Readonly<Record<number, string>> = { 1: '1, highest', 3: '3, the default', 5: '5, lowest' };

export interface AreaMenuProps {
  readonly state: AreaMenuState;
  /** The page's selection and its pick, and what sets the pick. */
  readonly selected: readonly string[]; readonly picked: string | null; readonly onPick: (pick: string | null) => void;
  /** Every area no pass has read. */
  readonly unscoured: readonly string[];
  /** Every area by its own id, and the areas a group's name holds. */
  readonly known: ReadonlySet<string>; readonly membersOf: (group: string) => readonly string[];
  readonly computedIds?: ComputedIds | undefined;
  /** What the actions call; a row with none to call is left out. */
  readonly onBump: BumpArea | null; readonly onTier: TierArea | null;
  /** Sets the areas above the delve queue's cut, starting its drain. */
  readonly onRun: ((ids: readonly string[]) => Promise<void>) | null;
  /** An action's failure in words, or null as one starts. */
  readonly onError: (text: string | null) => void;
}

/** What the open menu acts on: areas, and the group they are where they are one's. Null areas for the map's empty space. */
interface Target { readonly ids: readonly string[]; readonly group: string | null; readonly map: boolean }

/** Opens the menu at `e` on what the map has there: areas `names` with the pick a click on them makes, or empty space (null). */
export type MapMenu = (e: MouseEvent, on: { readonly names: readonly string[]; readonly pick: string } | null) => void;

function Registered({ action }: { action: Action }) {
  useAction(action);
  return null;
}

/**
 * The Scour page's context menu: `onContextMenu` for the page, which opens it on the areas the row, card or name under
 * the pointer stands for, `onMap` for the map, and `menu`, to mount beside them. It opens through the menu host, not `useContextMenu`,
 * which takes no event the map's canvas has already kept from the browser.
 */
export function useAreaMenu(props: AreaMenuProps): { onContextMenu: (e: MouseEvent) => void; onMap: MapMenu; menu: ReactNode } {
  const host = useMenuHost();
  const latest = useLatest(props);
  const target = useRef<Target>({ ids: [], group: null, map: false });
  const defined = useRef<(() => void) | null>(null);
  useEffect(() => () => { defined.current?.(); defined.current = null; }, []);

  const actions = useMemo((): readonly Action[] => {
    const now = (): AreaActions => areaActionsOf(target.current.ids, latest.current.state);
    const act = (what: string, ask: () => Promise<unknown>) => {
      latest.current.onError(null);
      ask().catch((e: Error) => latest.current.onError(`${what}: ${e.message}`));
    };
    const immediate = (id: string, label: string, run: () => void, rest: Partial<Action> = {}): Action =>
      ({ id: `${MENU}.${id}`, label, invoker: { timing: 'immediate', run }, ...rest });
    const taking = (id: string, label: string, read: () => AreaAction, run: (ids: readonly string[]) => Promise<unknown>) =>
      immediate(id, label, () => { const { ids } = read(); if (ids.length) act(label, () => run(ids)); }, { enabled: () => read().off ?? true });
    const bump = (queue: BumpQueue, label: string) => taking(queue, label, () => now()[queue], (ids) => latest.current.onBump!(ids, queue));
    /** Each rule in turn, saying how far it got where one fails. */
    const setLevel = (what: string, ids: readonly string[], level: TierLevel) => act(what, async () => {
      const { computedIds, onTier } = latest.current;
      const rules = tierTargetsOf(target.current.group ?? '', ids, computedIds);
      let done = 0;
      try {
        for (const id of rules) { await onTier!(id, level); done++; }
      } catch (e) {
        throw new Error(rules.length > 1 ? `set on ${done} of ${rules.length} areas, then ${(e as Error).message}` : (e as Error).message);
      }
    });
    const pick = (to: string | null) => latest.current.onPick(to);
    return [
      immediate('unscoured', 'Select all unscoured', () => pick(unscouredPickOf(latest.current.unscoured)), { enabled: () => latest.current.unscoured.length > 0 || 'Every area has been scoured' }),
      immediate('all', 'Select all', () => pick(ALL_AREAS_PICK)),
      immediate('clear', 'Clear selection', () => pick(null), { enabled: () => latest.current.picked !== null || 'Nothing is selected' }),
      bump('delve', 'Scour next'),
      bump('fix', 'Fix next'),
      taking('run', 'Run scours now', () => now().run, (ids) => latest.current.onRun!([...latest.current.state.cut, ...ids])),
      ...PRIORITIES.map((p) => immediate(`priority${p}`, PRIORITY_NAME[p] ?? String(p), () => setLevel(`Priority ${p}`, target.current.ids, String(p) as TierLevel))),
      immediate('ignore', 'Ignore', () => setLevel('Ignore', target.current.ids, now().ignored === 'all' ? 'on' : 'off'), { active: () => now().ignored === 'all' }),
    ];
  }, [latest]);

  const open = (e: MouseEvent, on: Target) => {
    if (!host) return;
    target.current = on;
    const { state, onBump, onRun, onTier } = latest.current;
    const row = (id: string, shortcut?: string) => pref.action(`${MENU}.${id}`, shortcut === undefined ? {} : { shortcut });
    // The row of the priority they have shows its ✓ at the end: weasel draws a checked row's ✓ in place of its icon.
    const priorityRow = (p: (typeof PRIORITIES)[number], has: boolean) => pref.action(`${MENU}.priority${p}`, { icon: icon(`priority${p}`), ...(has ? { shortcut: '✓' } : {}) });
    const does = areaActionsOf(on.ids, state);
    const count = on.ids.length;
    const counted = count === 1 ? on.ids[0]! : `${count} areas`;
    // A set's own label may count its areas already (`5 unscoured areas`).
    const heading = on.group === null ? counted : on.group.startsWith(`${count} `) ? on.group : `${on.group}: ${counted}`;
    // Defined as it opens, since its heading and counts are the target's.
    defined.current?.();
    defined.current = host.define({
      id: MENU,
      menu: pref.group('', {
        ...(on.map ? { map: pref.group('', { unscoured: row('unscoured'), all: row('all', isApplePlatform() ? '⌘A' : 'Ctrl+A'), clear: row('clear') }) } : {}),
        ...(count > 0 ? {
          areas: pref.group('', {
            heading: pref.label(heading),
            ...(onBump ? { delve: row('delve', countText(does.delve, count)), fix: row('fix', countText(does.fix, count)) } : {}),
            ...(onRun ? { run: row('run', countText(does.run, count)) } : {}),
            ...(onTier ? {
              priority: pref.group('Priority', Object.fromEntries(PRIORITIES.map((p) => [`p${p}`, priorityRow(p, does.priority === p)])), { as: 'menu' }),
              ignore: row('ignore'),
            } : {}),
          }),
        } : {}),
      }),
    });
    if (host.open({ menu: MENU, client: { x: e.clientX, y: e.clientY }, source: 'pointer' })) e.preventDefault();
  };

  /** Opens on `names`' areas, or on the selection holding them; picks them first where it does not. */
  const openOn = (e: MouseEvent, names: readonly string[], pick: string | null, map: boolean) => {
    const { known, membersOf, selected, picked, onPick } = latest.current;
    const hit = resolveAreas(names, known, membersOf);
    if (hit.length === 0) return;
    const { ids, keeps } = menuTargetsOf(hit, selected);
    const now = keeps ? picked : pick ?? pickOfAreas(hit);
    if (!keeps) onPick(now);
    const group = groupNameOf(now) ?? areaSetOf(now)?.label ?? null;
    open(e, { ids, group, map });
  };

  const onContextMenu = (e: MouseEvent) => {
    // One the map has taken, or raised in a portal: a dialog or the menu itself.
    if (e.defaultPrevented || !(e.target instanceof Element) || !e.currentTarget.contains(e.target)) return;
    // Text selected under the pointer is there to be copied.
    const text = window.getSelection();
    if (text && !text.isCollapsed && text.containsNode(e.target, true)) return;
    const on = areasUnder(e.target);
    if (on) openOn(e, on.ids, on.pick, false);
  };
  const onMap: MapMenu = (e, on) => {
    e.stopPropagation();
    if (on) openOn(e, on.names, on.pick, true);
    else open(e, { ids: [], group: null, map: true });
  };
  return { onContextMenu, onMap, menu: <>{actions.map((a) => <Registered key={a.id} action={a} />)}<ContextMenuHost /></> };
}
