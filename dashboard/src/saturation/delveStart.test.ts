import { describe, expect, it } from 'vitest';
import { delveStartOf, liveDelvePassesOf } from './delveStart';
import type { SaturationLedger, ScourHistoryRow } from './saturation.types';

const row = (r: Partial<ScourHistoryRow> & Pick<ScourHistoryRow, 'kind' | 'started'>): ScourHistoryRow =>
  ({ ledger: 'dc', area: 'dc', ended: null, usd: 0, ...r });
/** A fix run's row, which names its areas and no ledger. */
const fix = (r: Partial<ScourHistoryRow> & Pick<ScourHistoryRow, 'started'>): ScourHistoryRow => ({ kind: 'fix', ledger: null, ended: null, usd: 0, ...r });

// diagram.containers on 2026-12-04: a delve paused for D5, a whole fix run, a delve paused for D3, and its resume.
const rows = [
  row({ kind: 'delve', started: '2026-12-04T18:42', from: 2, to: 13, spotDefect: 'D5' }),
  fix({ started: '2026-12-04T21:19', spot: false, areas: ['other', 'dc'] }),
  row({ kind: 'delve', started: '2026-12-04T23:09', from: 14, to: 17, spotDefect: 'D3' }),
  fix({ started: '2026-12-04T23:30', spot: true, areas: ['dc'] }),
  row({ kind: 'delve', started: '2026-12-04T23:37', from: 18, to: 18, running: true }),
];

describe('delveStartOf', () => {
  it('runs back over spot pauses and the spot fixes between them, to the last whole fix run', () => {
    expect(delveStartOf(rows, 'dc')).toBe(14);
  });

  it('takes the live row alone after a delve that stopped by its rule', () => {
    const stopped = rows.map((r) => (r.from === 14 ? { ...r, spotDefect: undefined } : r));
    expect(delveStartOf(stopped, 'dc')).toBe(18);
  });

  it('joins a live delve with no row yet to the delve it resumes, else none', () => {
    expect(delveStartOf(rows.slice(0, 4), 'dc')).toBe(14);
    expect(delveStartOf(rows.slice(0, 2), 'dc')).toBeNull();
    expect(delveStartOf(rows, 'other')).toBeNull();
  });

  it('counts the passes a live delve has landed, none with no delve live', () => {
    const live = { id: 'dc', occasions: 18, passes: [], running: { does: 'delve', since: '2026-12-04T23:37:30Z' } } as unknown as SaturationLedger;
    expect(liveDelvePassesOf(live, rows)).toBe(5);
    expect(liveDelvePassesOf({ ...live, running: null }, rows)).toBe(0);
    expect(liveDelvePassesOf({ ...live, occasions: 17 }, rows.slice(0, 4))).toBe(4);
  });
});
