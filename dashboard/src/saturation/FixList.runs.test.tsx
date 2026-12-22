import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, within } from '@testing-library/react';
import { WeaselProvider } from '@weasel-js/core';
import { queueListOf, queueRowsOf } from '@dash/test/queueList';
import { renderWithIcons } from '@dash/test/icons';
import { FixList } from './FixList';
import type { FixQueueRow } from './saturation.types';

afterEach(cleanup);

const live = (area: string): FixQueueRow => ({ area, running: true, done: 0, batches: 2, open: null, phase: 'fixing' });
const queued = (area: string): FixQueueRow => ({ area, running: false, run: true, done: 0, open: 2, batches: 1 });

describe('FixList', () => {
  it('shows one row for a three-area run', () => {
    const areas = ['geom.one', 'geom.two', 'geom.three'];
    renderWithIcons(
      <WeaselProvider>
        <FixList rows={[...areas.map(live), queued('ui.four')]} ledgers={[]} runs={new Map(areas.map((a) => [a, 7]))} bumped={[]} picked={null} onPick={() => {}}
          sort={null} onSort={() => {}} onOrder={undefined} onRun={async () => {}} />
      </WeaselProvider>,
    );
    const rows = queueRowsOf(queueListOf('Fix queue'));
    // The run's row, ui.four's, and the end of the queue.
    expect(rows).toHaveLength(3);
    for (const area of ['one', 'two', 'three']) expect(rows[0]!.textContent).toContain(area);
    expect(within(rows[0]!).getAllByLabelText('fix run 7')).toHaveLength(1);
  });
});
