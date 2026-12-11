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
  moves: [{ to: 'svg.smil', files: ['packages/svg/src/smil.ts'], fileLines: { 'packages/svg/src/smil.ts': 1234 }, defects: [{ from: 'D3', to: 'D9' }] }],
  by: 'the delve cut, before delving svg.smil',
  cause: {
    at: '9f00aa11bb22cc33dd44', rule: { by: 'imports', maxFiles: 10, maxLines: 1000, tolerance: 1.25 }, commits: 3,
    listed: [{ sha: 'abc1234567890', subject: 'move begin offsets into smil' }],
    before: [{ id: 'svg.paintServers', files: 5, lines: 900 }, { id: 'svg.smil', files: 3, lines: 400 }],
    after: [{ id: 'svg.paintServers', files: 4, lines: 700 }, { id: 'svg.smil', files: 4, lines: 1634 }],
    added: ['packages/svg/src/smilClock.ts'], removed: [],
  },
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
    expect(screen.getByLabelText('files by directory').textContent).toMatch(/Before.*what left svg.paintServers.*After/);
    expect(screen.getByText('begin offsets drop their sign')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'D3 → D9' }));
    expect(onPickDefect).toHaveBeenCalledWith('svg.smil', 'D9');
  });

  it('says what started it, how many lines moved, and why: the rule, the areas before and after, and the commits between', () => {
    renderWithIcons(<SplitDetail row={carry} ledgers={[smil]} onPick={() => {}} onPickDefect={() => {}} />);
    expect(screen.getByText(/started by the delve cut, before delving svg.smil/)).toBeTruthy();
    expect(screen.getByText(/1 file, 1,234 lines, 1 defect moved/)).toBeTruthy();
    expect(screen.getByText(/groups each directory's files by what they import/)).toBeTruthy();
    expect(screen.getByText(/3 commits changed these files/)).toBeTruthy();
    expect(screen.getByText('1,634')).toBeTruthy();
    expect(screen.getByText('packages/svg/src/smilClock.ts')).toBeTruthy();
    expect(screen.getByText(/move begin offsets into smil/)).toBeTruthy();
    expect(screen.getByText('and 2 older')).toBeTruthy();
  });
});
