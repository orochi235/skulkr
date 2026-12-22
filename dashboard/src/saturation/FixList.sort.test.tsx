import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, within } from '@testing-library/react';
import { WeaselProvider } from '@weasel-js/core';
import { queueListOf, queueRowsOf } from '@dash/test/queueList';
import { renderWithIcons } from '@dash/test/icons';
import { FixList, fixFigureOf } from './FixList';
import type { ListedLedger } from './saturation.types';
import type { FixQueueRow } from './saturation.types';

afterEach(cleanup);

const tallyOf = (open: number, question = 0) => ({ open: open - question, fixing: 0, fixed: 0, landing: 0, closed: 0, question, closedBy: {} });
const row = (area: string, open: number, run: boolean): FixQueueRow => ({ area, running: false, run, done: 0, open, batches: 1, tally: tallyOf(open) });

describe('FixList under a column sort', () => {
  it('sorts each side of the cut on its own and keeps the cut between them', () => {
    const rows = [row('a', 1, true), row('b', 9, true), row('c', 5, false), row('d', 2, false)];
    renderWithIcons(
      <WeaselProvider>
        <FixList rows={rows} ledgers={[]} runs={new Map()} bumped={[]} picked={null} onPick={() => {}}
          sort={{ column: 'open', dir: 'desc' }} onSort={() => {}} onOrder={undefined} onRun={async () => {}} />
      </WeaselProvider>,
    );
    const list = queueListOf('Fix queue');
    expect(queueRowsOf(list).map((li) => li.textContent)).toEqual(['2–b900––', '1–a100––', '3–c500––', '4–d200––', 'end of queue']);
    const cut = within(list).getByRole('separator', { name: 'drag to set active items' });
    const [, a, c] = queueRowsOf(list);
    expect(a!.compareDocumentPosition(cut) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(cut.compareDocumentPosition(c!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('moves a row among the rows as drawn, sets that order through it, and turns the sort off', async () => {
    // Below the cut the queue's own order is c d e; sorted most open first it draws e d c.
    const rows = [row('a', 1, true), row('c', 2, false), row('d', 5, false), row('e', 9, false)];
    const orders: [readonly string[], readonly string[] | undefined][] = [];
    const sorts: unknown[] = [];
    renderWithIcons(
      <WeaselProvider>
        <FixList rows={rows} ledgers={[]} runs={new Map()} bumped={[]} picked={null} onPick={() => {}}
          sort={{ column: 'open', dir: 'desc' }} onSort={(next) => sorts.push(next)}
          onOrder={async (head, keep) => { orders.push([head, keep]); }} onRun={async () => {}} />
      </WeaselProvider>,
    );
    const c = queueRowsOf(queueListOf('Fix queue')).find((li) => li.textContent?.includes('c'))!;
    // A grid's keys are its cells'.
    const target = c.querySelector<HTMLElement>("[role='gridcell']") ?? c;
    target.focus();
    fireEvent.keyDown(target, { key: 'ArrowUp', altKey: true });
    expect(orders).toEqual([[['e', 'c'], ['e']]]);
    expect(sorts).toEqual([null]);
  });

  it('draws the cut above the end of the queue when every area is above it', () => {
    renderWithIcons(
      <WeaselProvider>
        <FixList rows={[row('a', 1, true), row('b', 2, true)]} ledgers={[]} runs={new Map()} bumped={[]} picked={null} onPick={() => {}}
          sort={null} onSort={() => {}} onOrder={undefined} onRun={async () => {}} />
      </WeaselProvider>,
    );
    const list = queueListOf('Fix queue');
    const options = queueRowsOf(list);
    const cut = within(list).getByRole('separator', { name: 'drag to set active items' });
    expect(options.at(-1)!.textContent).toBe('end of queue');
    expect(options.at(-2)!.compareDocumentPosition(cut) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(cut.compareDocumentPosition(options.at(-1)!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("counts an area's open questions apart from its open defects, from the row's tally, else its ledger's", () => {
    const ledger = { tally: { ...tallyOf(7, 2), fixed: 1, landing: 1, closed: 3 } } as unknown as ListedLedger;
    expect(fixFigureOf({ ...row('a', 7, true), tally: tallyOf(7, 2) }, ledger, 'open')).toBe(5);
    expect(fixFigureOf(undefined, ledger, 'open')).toBe(5);
    expect(fixFigureOf(undefined, ledger, 'questions')).toBe(2);
    expect([fixFigureOf(undefined, ledger, 'unlanded'), fixFigureOf(undefined, ledger, 'closed')]).toEqual([2, 3]);
  });
});
