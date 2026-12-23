import { fireEvent, render } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { GroupShelves } from './guidedGroup';
import type { SaturationLedger } from './saturation.types';

const ledger = (id: string, state: string, tile: string) => ({
  id, area: id, defects: [{ id: 'D1' }], states: { D1: { state, reason: null, run: null, tile } },
  fix: { batches: [{ n: 1, defects: [{ id: 'D1', size: null, recurrent: false }] }], ask: [], statuses: {}, lastRun: null },
}) as unknown as SaturationLedger;

describe('GroupShelves', () => {
  it('traces the hovered tile alone where two areas both have a D1, naming its area', () => {
    const heard = vi.fn();
    const members = [ledger('swift', 'closed', 'fixed'), ledger('swift.code', 'open', 'to fix')];
    const Host = () => {
      const [traced, setTraced] = useState<string | null>(null);
      return <GroupShelves members={members} onPickDefect={() => {}} traced={traced} onTrace={(id) => { heard(id); setTraced(id); }} />;
    };
    const { container } = render(<Host />);
    const shelves = [...container.querySelectorAll('svg')];
    fireEvent.pointerEnter(shelves[1]!.querySelector('[data-tile="D1"]')!);
    expect(heard).toHaveBeenLastCalledWith('swift.code D1');
    // The tile's own top and side are polygons too; the outline is the one more.
    expect(shelves.map((v) => v.querySelectorAll('polygon').length)).toEqual([2, 3]);
  });
});
