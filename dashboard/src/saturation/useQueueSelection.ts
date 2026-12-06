import type { EventModifiers } from '@weasel-js/gestures';
import { intentOf, select, type SelectPolicy, type Selection } from '@weasel-js/select';
import { useEffect, useState } from 'react';

/** A list's convention: Cmd (or Ctrl) toggles a row, Shift takes the rows from the anchor. */
const POLICY: SelectPolicy = { mode: 'multiple', toggle: ['meta', 'ctrl'], range: 'shift' };

/** The selection a press makes in a queue drawn in `order`: a plain press the row alone, Cmd a toggle, Shift a range. */
export const pressedIn = (was: Selection<string>, id: string, mods: EventModifiers, order: readonly string[]): Selection<string> =>
  select(was, id, intentOf({ shift: mods.shiftKey, meta: mods.metaKey, ctrl: mods.ctrlKey }, POLICY), { order });

/**
 * A queue's selected rows, several at once: a press picks its area (`onPick`, which the detail pane shows) and selects
 * by its modifiers; Shift+arrow keys report a range (`range`). An area picked from outside the list (the map) becomes
 * the selection alone unless it is already in it.
 */
export function useQueueSelection({ picked, order, onPick }: { picked: string | null; order: readonly string[]; onPick: (id: string) => void }) {
  const [sel, setSel] = useState<Selection<string>>({ ids: picked ? [picked] : [], anchor: picked });
  useEffect(() => {
    setSel((was) => (picked === null ? { ids: [], anchor: null } : was.ids.includes(picked) ? was : { ids: [picked], anchor: picked }));
  }, [picked]);
  // Rows that left the queue leave the selection.
  const ids = sel.ids.filter((id) => order.includes(id));
  return {
    ids,
    isSelected: (id: string) => ids.includes(id),
    press: (id: string, mods: EventModifiers) => {
      setSel((was) => pressedIn(was, id, mods, order));
      onPick(id);
    },
    range: (range: string[]) => setSel((was) => ({ ids: range, anchor: was.anchor })),
  };
}
