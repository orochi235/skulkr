import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DefectRows } from './DefectRows';
import type { TableRow } from './LedgerDetail';
import type { SaturationLedger } from './saturation.types';

const rowOf = (ledger: string, claim: string): TableRow => {
  const d = { id: 'D1', claim, where: 'x.ts:1', severity: 'high', sightings: 2, sources: [], registry: null } as unknown as TableRow['d'];
  return { id: `${ledger}/D1`, d, of: { id: ledger, defects: [d], occasions: 3, states: null, fix: null } as unknown as SaturationLedger, group: 'Unresolved', closed: false, tag: null };
};

const table = () => render(
  <DefectRows rows={[rowOf('a', 'the live claim'), rowOf('a.old', 'the older claim')]}>
    <table>
      <thead><tr><th>head</th></tr></thead>
      <tbody>
        <tr><td><span data-row="a/D1">D1</span></td><td>one</td><td><span title="its own">hint</span></td></tr>
        <tr><td><span data-row="a.old/D1">D1</span></td><td>two</td></tr>
      </tbody>
    </table>
  </DefectRows>,
);
const tip = () => screen.queryByRole('tooltip')?.textContent ?? null;

describe('the defects table', () => {
  it("calls out the hovered row's defect, from its own ledger where ids repeat", () => {
    table();
    fireEvent.pointerMove(screen.getByText('one'));
    expect(tip()).toMatch(/the live claim.*seen in 2 of 3 passes/);
    fireEvent.pointerMove(screen.getByText('two'));
    expect(tip()).toMatch(/the older claim/);
  });

  it('calls out nothing over the header, or over a part of a row with a tooltip of its own', () => {
    table();
    for (const text of ['head', 'hint']) {
      fireEvent.pointerMove(screen.getByText('one'));
      expect(tip()).not.toBeNull();
      fireEvent.pointerMove(screen.getByText(text));
      expect(tip()).toBeNull();
    }
  });
});
