import { describe, expect, it } from 'vitest';
import { pressedIn } from './useQueueSelection';

const order = ['a', 'b', 'c', 'd', 'e'];
const mods = (m: { shift?: boolean; meta?: boolean; ctrl?: boolean } = {}) => ({ shiftKey: !!m.shift, metaKey: !!m.meta, ctrlKey: !!m.ctrl, altKey: false });
const at = (ids: string[], anchor: string | null = ids[0] ?? null) => ({ ids, anchor });

describe('a queue press', () => {
  it('selects the row alone with no modifier', () => {
    expect(pressedIn(at(['a', 'b']), 'd', mods(), order).ids).toEqual(['d']);
  });

  it('toggles a row with Cmd or Ctrl', () => {
    expect(pressedIn(at(['a']), 'c', mods({ meta: true }), order).ids).toEqual(['a', 'c']);
    expect(pressedIn(at(['a', 'c']), 'c', mods({ ctrl: true }), order).ids).toEqual(['a']);
  });

  it('takes the rows from the anchor to the pressed row with Shift, in the order drawn', () => {
    expect([...pressedIn(at(['b']), 'e', mods({ shift: true }), order).ids].sort()).toEqual(['b', 'c', 'd', 'e']);
    expect([...pressedIn(at(['d']), 'b', mods({ shift: true }), order).ids].sort()).toEqual(['b', 'c', 'd']);
  });
});
