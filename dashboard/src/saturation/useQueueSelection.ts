import { isContextPress, type EventModifiers } from '@weasel-js/gestures';
import { intentOf, select, type SelectPolicy, type Selection } from '@weasel-js/select';
import { pickOfSelection, selectionOf, useSelectedAreas } from './areaSelection';

/** A list's convention: Cmd (or Ctrl) toggles a row, Shift takes the rows from the anchor. */
const POLICY: SelectPolicy = { mode: 'multiple', toggle: ['meta', 'ctrl'], range: 'shift' };

/** The selection a press makes in a queue drawn in `order`: a plain press the row alone, Cmd a toggle, Shift a range. */
export const pressedIn = (was: Selection<string>, id: string, mods: EventModifiers, order: readonly string[]): Selection<string> =>
  select(was, id, intentOf({ shift: mods.shiftKey, meta: mods.metaKey, ctrl: mods.ctrlKey }, POLICY), { order });

/**
 * A queue's selected rows: the page's selection (`useSelectedAreas`), those of it the queue holds. A plain press picks
 * the row's area; Cmd toggles it and Shift takes the rows from the anchor, as Shift+arrow keys do (`range`), the areas
 * selected elsewhere staying through a toggle.
 */
export function useQueueSelection({ picked, order, onPick }: { picked: string | null; order: readonly string[]; onPick: (pick: string | null) => void }) {
  const all = useSelectedAreas(picked);
  const ids = all.filter((id) => order.includes(id));
  return {
    ids,
    isSelected: (id: string) => all.includes(id),
    // A Ctrl-click on a Mac is a right-click, the context menu's.
    press: (id: string, mods: EventModifiers) => isContextPress(mods) || onPick(pickOfSelection(pressedIn(selectionOf(all), id, mods, order))),
    range: (range: string[]) => onPick(pickOfSelection({ ids: range, anchor: all[0] ?? null })),
  };
}
