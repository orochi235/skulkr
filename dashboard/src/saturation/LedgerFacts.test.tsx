import { describe, expect, it } from 'vitest';
import { ageText, agoText } from './format';
import { lastFlushText, yieldGridOf } from './LedgerFacts';
import type { SaturationLedger } from './saturation.types';

const ledger = {
  occasions: 4, distinct: 6, unseen: 3.4, costUsd: 8, lines: 2000, defectsPerKloc: 3, unseenPerKloc: 1.7, usdPerKloc: 4,
  defects: [{ id: 'D1', registry: null }, { id: 'D2', registry: { status: 'fixed' } }],
  fix: { batches: [], ask: [], statuses: { D1: { status: 'fixed', run: 1, branch: 'b', verified: true } } },
  tally: { open: 0, fixing: 0, fixed: 1, landing: 0, closed: 1, question: 0, closedBy: { registry: 1 } },
} as unknown as SaturationLedger;

describe('the yield grid', () => {
  it('gives found, left, and what finding and fixing spent, per thousand lines, per pass and per defect', () => {
    const { cols, rows } = yieldGridOf({ ...ledger, cost: { detectUsd: 8, fixUsd: 3, perFound: 8 / 6, perClosed: 1.5 } });
    expect(cols).toEqual(['area', '/ kloc', '/ pass', '/ defect']);
    expect(rows.map((r) => [r.label, ...r.cells])).toEqual([
      ['found', '6', '3.0', '1.5', '–'], ['closed', '1', '0.5', '–', '–'], ['left', '3', '1.7', '–', '–'],
      ['finding', '$8.00', '$4.00', '$2.00', '$1.33'], ['fixing', '$3.00', '$1.50', '–', '$1.50'],
    ]);
  });

  it('drops the per-thousand-lines column where lines are unknown, and a fixing figure per defect before any fix', () => {
    const grid = yieldGridOf({ ...ledger, lines: null });
    expect(grid.cols).toEqual(['area', '/ pass', '/ defect']);
    expect(grid.rows.at(-1)!.cells).toEqual(['$0.00', '–', '–']);
  });
});

describe("a ledger's last flush", () => {
  it('reads never before any fix run, running while one is out, and its finish time after', () => {
    expect(lastFlushText(null, 0)).toBe('never');
    expect(lastFlushText({ finished: null }, 0)).toBe('running');
    const now = Date.parse('2026-11-26T22:00:00');
    expect(lastFlushText({ finished: '2026-11-26T21:17:45' }, now)).toMatch(/9:17/);
  });
});

describe('ageText', () => {
  it('gives the largest whole unit alone', () => {
    const now = Date.parse('2026-11-28T12:00:00Z');
    expect(ageText('2026-11-28T11:59:20Z', now)).toBe('40s');
    expect(ageText('2026-11-28T11:48:00Z', now)).toBe('12m');
    expect(ageText('2026-11-26T09:00:00Z', now)).toBe('2d');
    expect(ageText(null, now)).toBe('–');
  });
});

describe('agoText', () => {
  it('says how long ago in its largest whole unit', () => {
    const now = Date.parse('2026-11-28T12:00:00Z');
    expect(agoText(null, now)).toBe('–');
    expect(agoText('2026-11-28T11:59:30Z', now)).toBe('just now');
    expect(agoText('2026-11-28T11:48:00Z', now)).toBe('12m ago');
    expect(agoText('2026-11-28T09:00:00Z', now)).toBe('3h ago');
    expect(agoText('2026-11-24T09:00:00Z', now)).toBe('4d ago');
  });
});
