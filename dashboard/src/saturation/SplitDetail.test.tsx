import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { renderWithIcons } from '@dash/test/icons';
import { SplitDetail } from './SplitDetail';
import { rowPickOf, splitRowOf } from './historyRows';
import type { SaturationLedger, ScourHistoryRow } from './saturation.types';

afterEach(cleanup);

const carry = {
  kind: 'split', moved: true, ledger: 'svg.paintServers', area: 'svg.paintServers', commit: '24267f500e7d76012c05', parts: ['svg.smil'],
  defects: 1, retired: false, started: '2026-12-08T00:20:44Z', ended: '2026-12-08T00:20:45Z', usd: 0,
  moves: [{ to: 'svg.smil', files: ['packages/svg/src/smil.ts'], defects: [{ from: 'D3', to: 'D9' }] }],
} as unknown as ScourHistoryRow;

const smil = { id: 'svg.smil', area: 'svg.smil', files: 4, defects: [{ id: 'D9', claim: 'begin offsets drop their sign', where: 'packages/svg/src/smil.ts:40', severity: 'medium' }] } as unknown as SaturationLedger;

describe('SplitDetail', () => {
  it("is what a carry's History row picks", () => {
    expect(splitRowOf(rowPickOf(carry), [carry])).toBe(carry);
    expect(splitRowOf('svg.smil', [carry])).toBeNull();
  });

  it('shows the files a carry moved and each defect as it was numbered and is now, with its claim', () => {
    const onPickDefect = vi.fn();
    renderWithIcons(<SplitDetail row={carry} ledgers={[smil]} onPick={() => {}} onPickDefect={onPickDefect} />);
    expect(screen.getByText('packages/svg/src/smil.ts')).toBeTruthy();
    expect(screen.getByText(/svg.paintServers kept its other files/)).toBeTruthy();
    expect(screen.getByText('begin offsets drop their sign')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'D3 → D9' }));
    expect(onPickDefect).toHaveBeenCalledWith('svg.smil', 'D9');
  });
});
