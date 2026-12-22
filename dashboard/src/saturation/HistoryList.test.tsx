import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
import { renderWithIcons } from '@dash/test/icons';
import { HistoryList } from './HistoryList';
import type { ScourHistoryRow } from './saturation.types';

afterEach(cleanup);

const delve = (ledger: string, from: number, extra: Partial<ScourHistoryRow> = {}): ScourHistoryRow =>
  ({ kind: 'delve', ledger, area: ledger, started: '2026-12-03T10:00:00Z', ended: '2026-12-03T11:00:00Z', usd: 1, from, to: from + 4, found: 2, ...extra }) as ScourHistoryRow;

describe('HistoryList', () => {
  it('marks a delve that stopped for a spot fix, and no other', () => {
    renderWithIcons(<HistoryList rows={[delve('a', 1, { spotDefect: 'D5' }), delve('b', 1)]} picked={null} onPick={() => {}} />);
    expect(screen.getAllByRole('img', { name: /stopped for a spot fix/ }).map((m) => m.getAttribute('aria-label'))).toEqual(['stopped for a spot fix of D5']);
  });

  it("names a split's row by its parent, not by the key its click picks", () => {
    const split = { kind: 'split', area: 'svg.paint', commit: 'c0ffee', parts: ['svg.paint_1', 'svg.paint_2'], defects: 2, ended: '2026-12-03T11:00:00Z', usd: 0 } as ScourHistoryRow;
    renderWithIcons(<HistoryList rows={[split]} picked={null} onPick={() => {}} />);
    expect(screen.getByRole('button').textContent).toContain('svg.paint');
    expect(screen.getByRole('button').textContent).not.toContain('split:');
  });

  it("tags a triage job with its number, and an older triage line with none", () => {
    const triage = (run?: number) => ({ kind: 'triage', ledger: 'a', area: 'a', commit: 'c', started: '2026-12-03T10:00:00Z', ended: '2026-12-03T11:00:00Z', usd: 0.4, rulings: 1, fix: 1, dismiss: 0, fixed: 0, read: 0, ask: 0, left: 0, ...(run === undefined ? {} : { run }) }) as ScourHistoryRow;
    renderWithIcons(<HistoryList rows={[triage(312), triage()]} picked={null} onPick={() => {}} />);
    expect(screen.getAllByLabelText(/^triage \d+$/).map((t) => t.textContent)).toEqual(['312']);
  });
});
