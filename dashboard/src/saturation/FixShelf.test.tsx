import { fireEvent, render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { FixShelf, shelfLayoutOf } from './FixShelf';
import { isDefectClosed, isDefectHeld, isFixSettled, shelfStatusOf } from './fixStatus';
import type { FixShelf as FixShelfData } from './saturation.types';

const shelf: FixShelfData = {
  batches: [
    { n: 1, defects: [{ id: 'D1', size: 'function', recurrent: true }, { id: 'D2', size: 'line', recurrent: false }] },
    { n: 2, defects: [{ id: 'D3', size: 'design', recurrent: false }] },
  ],
  ask: [],
  statuses: { D1: { status: 'fixed', run: 1, branch: 'scour1-core-b1' }, D3: { status: 'fixing', run: 2, branch: null } },
};

describe('FixShelf', () => {
  it("stands one tile per defect, all one size, batches apart, each in its status's color", () => {
    const { groups } = shelfLayoutOf(shelf);
    expect(groups.map((g) => g.books.map((b) => [b.id, b.status, b.h]))).toEqual([[['D1', 'fixed', 26], ['D2', 'waiting', 26]], [['D3', 'fixing', 26]]]);
    expect(groups[1]!.books[0]!.x - groups[0]!.books[1]!.x).toBeGreaterThan(9);
  });

  it("names each tile's status and run, and picks its defect when clicked", () => {
    const pick = vi.fn();
    const { container } = render(<FixShelf shelf={shelf} onPickDefect={pick} />);
    const titles = [...container.querySelectorAll('title')].map((t) => t.textContent);
    expect(titles).toEqual([
      'D1 · batch 1 · fixed (fix run 1, scour1-core-b1) · recurrent', 'D2 · batch 1 · waiting', 'D3 · batch 2 · fixing (fix run 2)',
    ]);
    fireEvent.click(container.querySelectorAll('svg > g > g')[1]!);
    expect(pick).toHaveBeenCalledWith('D2');
  });

  it("shows a defect out now by its stage, and settles a fix only once it is verified on a branch or fixed in the registry", () => {
    expect(shelfStatusOf({ status: 'fixing', run: 2, branch: null, stage: 'repairing' })).toBe('repairing');
    const fixed = { status: 'fixed' as const, run: 2, branch: 'b', verified: true };
    expect(shelfStatusOf(fixed, new Set([1]))).toBe('merging');
    expect(shelfStatusOf(fixed, new Set([2]))).toBe('fixed');
    expect(shelfStatusOf(fixed)).toBe('fixed');
    expect(shelfStatusOf({ ...fixed, verified: false }, new Set())).toBe('fixed');
    expect(shelfStatusOf({ status: 'fixing', run: 2, branch: null })).toBe('fixing');
    expect(shelfStatusOf(undefined)).toBe('waiting');
    const gone = { status: 'not a defect' as const, run: 2, branch: 'b', verified: true, why: '(no longer applies). Commit abc filters it.' };
    expect(shelfStatusOf(gone)).toBe('stale');
    expect(shelfStatusOf({ ...gone, why: 'Intended; documented.' })).toBe('not a defect');
    expect(shelfStatusOf({ ...gone, ruled: { ruling: 'dismiss', date: '2026-11-30' } })).toBe('not a defect');
    expect(isFixSettled({ status: 'fixed', run: 1, branch: 'b', verified: true }, null, new Set([1]))).toBe(true);
    // A verified fix whose run has not landed leaves its defect open.
    expect(isFixSettled({ status: 'fixed', run: 1, branch: 'b', verified: true }, null, new Set())).toBe(false);
    expect(isFixSettled({ status: 'fixed', run: 1, branch: 'b', verified: false }, null, new Set([1]))).toBe(false);
    expect(isFixSettled({ status: 'not a defect', run: 1, branch: 'b', verified: true }, null, new Set([1]))).toBe(false);
    expect(isFixSettled(undefined, { status: 'fixed' }, new Set([1]))).toBe(true);
    expect(isDefectClosed({ status: 'not a defect', run: 1, branch: 'b', verified: true }, null, new Set([1]))).toBe(true);
    expect(isDefectClosed({ status: 'question', run: 1, branch: 'b', verified: true }, { status: 'open' }, new Set([1]))).toBe(false);
    expect(isDefectClosed({ status: 'moved', run: null, branch: null }, null, new Set())).toBe(true);
    const filed = { status: 'filed' as const, run: 1, branch: null, ruled: { ruling: 'filed' as const, date: '2026-11-28', in: 'docs/TODO.md' } };
    expect(isDefectClosed(filed, { status: 'open' }, new Set([1]))).toBe(true);
    expect(isDefectHeld({ ask: ['D1', 'D2'], statuses: { D1: filed } }, 'D1')).toBe(false);
    expect(isDefectHeld({ ask: ['D1', 'D2'], statuses: { D1: filed } }, 'D2')).toBe(true);
  });

  it('gathers done batches into one group at the end, and by status dissolves the batches into one run', () => {
    const done: FixShelfData = {
      batches: [
        { n: 1, defects: [{ id: 'D1', size: null, recurrent: false }, { id: 'D2', size: null, recurrent: false }] },
        { n: 2, defects: [{ id: 'D3', size: null, recurrent: false }] },
        { n: 3, defects: [{ id: 'D4', size: null, recurrent: false }] },
      ],
      ask: [],
      statuses: {
        D1: { status: 'not a defect', run: 1, branch: 'b' }, D2: { status: 'fixed', run: 1, branch: 'b' },
        D3: { status: 'fixing', run: 2, branch: null, stage: 'writing' }, D4: { status: 'fixed', run: 1, branch: 'c' },
      },
    };
    const ids = (order: 'batch' | 'status') => shelfLayoutOf(done, order).groups.map((g) => [g.label, g.books.map((b) => b.id)]);
    expect(ids('batch')).toEqual([['b2', ['D3']], ['done', ['D1', 'D2', 'D4']]]);
    expect(ids('status')).toEqual([['', ['D3', 'D2', 'D4', 'D1']]]);
  });

  it("keeps a traced defect's whole batch in color", () => {
    const { container } = render(<FixShelf shelf={shelf} traced="D2" />);
    const groups = [...container.querySelectorAll('svg > g')];
    expect(groups.map((g) => g.getAttribute('class') ?? '')).toEqual([expect.stringContaining('tracedGroup'), '']);
  });
});
