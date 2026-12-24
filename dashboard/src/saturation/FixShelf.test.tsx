import { fireEvent, render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { causeOf, FixShelf, shelfLayoutOf, TriageShelf } from './FixShelf';
import { statesOf } from './fixStatus';
import type { DefectState, FixShelf as FixShelfData } from './saturation.types';

const shelf: FixShelfData = {
  batches: [
    { n: 1, defects: [{ id: 'D1', size: 'function', recurrent: true }, { id: 'D2', size: 'line', recurrent: false }] },
    { n: 2, defects: [{ id: 'D3', size: 'design', recurrent: false }] },
  ],
  ask: [],
  statuses: { D1: { status: 'fixed', run: 1, branch: 'scour1-core-b1' }, D3: { status: 'fixing', run: 2, branch: null } },
};
const closed = (reason: DefectState['reason'], tile: DefectState['tile']): DefectState => ({ state: 'closed', reason, run: 1, tile });
const fixing = (tile: DefectState['tile']): DefectState => ({ state: 'fixing', reason: null, run: 2, tile });
const states = statesOf({ states: { D1: closed('landed', 'fixed'), D3: fixing('fixing') } });

describe('TriageShelf', () => {
  it('stands the questions, then the queued defects, on one shelf, with no plan needed', () => {
    const { container, getByRole, queryByText, rerender } = render(<TriageShelf ids={{ awaiting: ['D3'], unread: ['D1', 'D2'] }} shelf={null} states={states} />);
    expect([...container.querySelectorAll('[data-tile]')].map((t) => t.getAttribute('data-tile'))).toEqual(['D3', 'D1', 'D2']);
    expect(getByRole('img')).toHaveAccessibleName('3 defects in 2 groups');
    rerender(<TriageShelf ids={{ awaiting: [], unread: ['D1'] }} shelf={shelf} states={states} />);
    expect(queryByText('questions')).toBeNull();
    expect(queryByText('queued')).not.toBeNull();
  });
});

describe('causeOf', () => {
  it("reads the cause off a ruling's first sentence, past a file name's dots", () => {
    expect(causeOf('One cause: rawWatch (watch/watch.go:57) loses the tag. Do not add a check per case.')).toBe('One cause: rawWatch (watch/watch.go:57) loses the tag.');
    expect(causeOf('no full stop')).toBe('no full stop');
  });
});

describe('FixShelf', () => {
  it("stands one tile per defect, all one size, batches apart, each in its status's color", () => {
    const { groups } = shelfLayoutOf(shelf, states);
    expect(groups.map((g) => g.books.map((b) => [b.id, b.status, b.h]))).toEqual([[['D1', 'fixed', 26], ['D2', 'waiting', 26]], [['D3', 'fixing', 26]]]);
    expect(groups[1]!.books[0]!.x - groups[0]!.books[1]!.x).toBeGreaterThan(9);
  });

  it("names each tile's status and run, and picks its defect when clicked", () => {
    const pick = vi.fn();
    const { container } = render(<FixShelf shelf={shelf} states={states} onPickDefect={pick} />);
    const titles = [...container.querySelectorAll('title')].map((t) => t.textContent);
    expect(titles).toEqual([
      'D1 · batch 1 · fixed (fix run 1, scour1-core-b1) · recurrent', 'D2 · batch 1 · waiting', 'D3 · batch 2 · fixing (fix run 2)',
    ]);
    fireEvent.click(container.querySelectorAll('svg > g > g')[1]!);
    expect(pick).toHaveBeenCalledWith('D2');
  });

  it('gathers done batches into one group at the end', () => {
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
    const served = statesOf({ states: { D1: closed('dismissed', 'not a defect'), D2: closed('landed', 'fixed'), D3: fixing('writing'), D4: closed('landed', 'fixed') } });
    expect(shelfLayoutOf(done, served).groups.map((g) => [g.label, g.books.map((b) => b.id)])).toEqual([['b2', ['D3']], ['done', ['D1', 'D2', 'D4']]]);
  });

  it("keeps a traced defect's whole batch in color", () => {
    const { container } = render(<FixShelf shelf={shelf} states={states} traced="D2" />);
    const groups = [...container.querySelectorAll('svg > g')];
    expect(groups.map((g) => g.getAttribute('class') ?? '')).toEqual([expect.stringContaining('tracedGroup'), '']);
  });
});
