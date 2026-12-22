import { afterEach, describe, expect, it } from 'vitest';
import { cleanup } from '@testing-library/react';
import { WeaselProvider } from '@weasel-js/core';
import { queueListOf, queueRowsOf } from '@dash/test/queueList';
import { renderWithIcons } from '@dash/test/icons';
import { PriorityCell, QueueFrame } from './QueueFrame';
import { END_OF_QUEUE } from './useQueueCut';

afterEach(cleanup);

describe('QueueFrame', () => {
  it('draws rows out of the queue after its end, so a cut at the end stays above them', () => {
    renderWithIcons(
      <WeaselProvider>
        <QueueFrame label="Delve queue" columns={[]} sort={null} onSort={() => {}} error={null} queued={1}
          rows={[{ id: 'a', label: 'a' }]} after={[{ id: 'held', muted: true, label: 'held' }]}
          listProps={{ endRow: true, cuts: [END_OF_QUEUE], onCutsChange: () => {}, minGroup: 0 } as never}
          select={{ press: () => {}, range: () => {} }} />
      </WeaselProvider>,
    );
    const list = queueListOf('Delve queue');
    const order = [...list.querySelectorAll(":is([role='option'], [role='row'])[aria-selected], [role='separator']")].map((el) => (el.getAttribute('role') === 'separator' ? 'cut' : el.textContent));
    expect(order).toEqual(['a', 'cut', 'end of queue', 'held']);
    expect(queueRowsOf(list)).toHaveLength(3);
  });

  it('draws a priority as its shape, 1 a nine-pointed star to 5 a small circle, 4 a ring, and a dash for none', () => {
    const shapeOf = (priority: number | null) => {
      const { container, unmount } = renderWithIcons(<PriorityCell priority={priority} />);
      const svg = container.querySelector('svg');
      const out = svg === null ? container.textContent : `${svg.getAttribute('aria-label')}: ${svg.firstElementChild?.tagName}${svg.firstElementChild?.tagName === 'polygon' ? ` ${svg.firstElementChild.getAttribute('points')!.split(' ').length}` : ''}`;
      unmount();
      return out;
    };
    expect([1, 2, 3, 4, 5, null].map(shapeOf)).toEqual(['priority 1: polygon 18', 'priority 2: polygon 10', 'priority 3: circle', 'priority 4: circle', 'priority 5: circle', '–']);
  });
});
