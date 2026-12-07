import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, screen, within } from '@testing-library/react';
import { WeaselProvider } from '@weasel-js/core';
import { renderWithIcons } from '@dash/test/icons';
import { FixList } from './FixList';
import type { FixQueueRow } from './saturation.types';

afterEach(cleanup);

const row = (area: string, open: number, run: boolean): FixQueueRow => ({ area, running: false, run, done: 0, open, batches: 1 });

describe('FixList under a column sort', () => {
  it('sorts each side of the cut on its own and keeps the cut between them', () => {
    const rows = [row('a', 1, true), row('b', 9, true), row('c', 5, false), row('d', 2, false)];
    renderWithIcons(
      <WeaselProvider>
        <FixList rows={rows} ledgers={[]} runs={new Map()} bumped={[]} picked={null} onPick={() => {}}
          sort={{ column: 'open', dir: 'desc' }} onSort={() => {}} onOrder={undefined} onRun={async () => {}} />
      </WeaselProvider>,
    );
    const list = screen.getByRole('listbox', { name: 'Fix queue' });
    expect(within(list).getAllByRole('option').map((li) => li.textContent)).toEqual(['2b9–1–', '1a1–1–', '3c5–1–', '4d2–1–']);
    const cut = within(list).getByRole('separator', { name: 'drag to set active items' });
    const [, a, c] = within(list).getAllByRole('option');
    expect(a!.compareDocumentPosition(cut) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(cut.compareDocumentPosition(c!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
