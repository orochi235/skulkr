/** The Scour page's one selection of areas, which the map, the queues, the ledger list, History and the run cards all
 *  read and change. It is the page's pick itself: one area's id, several as an area set, or a group; no panel keeps its own. */
import { createContext, useContext, useMemo } from 'react';
import { isContextPress } from '@weasel-js/gestures';
import type { Selection } from '@weasel-js/select';
import { ALL_AREAS_PICK, areaSetOf, areaSetPickOf, groupNameOf } from './groupPick';
import { SPLIT_PICK } from './historyRows';

/** The areas pick `pick` names by itself: a set's, or its one; none for a group or every area, which take the map to
 *  list, or for a split. */
export const areasIn = (pick: string | null): readonly string[] => {
  if (pick === null || pick === ALL_AREAS_PICK || pick.startsWith(SPLIT_PICK) || groupNameOf(pick) !== null) return [];
  return areaSetOf(pick)?.members ?? [pick];
};

/** `ids` as a selection, its anchor (the end a Shift range runs from) the first, where `pickOfSelection` puts it. */
export const selectionOf = (ids: readonly string[]): Selection<string> => ({ ids, anchor: ids[0] ?? null });

/** The pick holding `sel`: null for none, an area alone by its id, several as an area set led by the anchor. */
export const pickOfSelection = ({ ids, anchor }: Selection<string>): string | null => {
  if (ids.length <= 1) return ids[0] ?? null;
  const led = anchor !== null && ids.includes(anchor) ? [anchor, ...ids.filter((id) => id !== anchor)] : ids;
  return areaSetPickOf(`${ids.length} areas`, led);
};

/** `ids` with `targets` taken out where all of them are in, else added: what a Cmd-click on something naming `targets` does. */
export const toggled = (ids: readonly string[], targets: readonly string[]): Selection<string> =>
  targets.every((t) => ids.includes(t))
    ? selectionOf(ids.filter((id) => !targets.includes(id)))
    : { ids: [...ids, ...targets.filter((t) => !ids.includes(t))], anchor: targets.at(-1) ?? null };

interface AreaSelection {
  /** The selected areas, a picked group's listed out. */
  readonly ids: readonly string[];
  /** Adds areas to the selection, or takes them out where all are in. */
  readonly toggle: (targets: readonly string[]) => void;
}

const Selected = createContext<AreaSelection | null>(null);
export const AreaSelectionProvider = Selected.Provider;

/** The selected areas, from the page's selection; those `picked` names by itself where no page provides one. */
export function useSelectedAreas(picked: string | null): readonly string[] {
  const shared = useContext(Selected);
  return useMemo(() => shared?.ids ?? areasIn(picked), [shared?.ids, picked]);
}

type Mods = Readonly<Record<'metaKey' | 'ctrlKey', boolean>>;

/** A click or key on something naming areas `ids`: with Cmd (or Ctrl) held it toggles them in the page's selection, else
 *  it picks `pick`, by default the one area. A Ctrl-click on a Mac is a right-click, the context menu's. */
export function useAreaPress(onPick: (pick: string) => void): (ids: string | readonly string[], mods: Mods, pick?: string) => void {
  const shared = useContext(Selected);
  return (ids, mods, pick) => {
    if (isContextPress(mods)) return;
    const areas = typeof ids === 'string' ? [ids] : ids;
    if (shared && (mods.metaKey || mods.ctrlKey) && areas.length) shared.toggle(areas);
    else onPick(pick ?? areas[0] ?? '');
  };
}
