import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, screen, within } from '@testing-library/react';
import { WeaselProvider } from '@weasel-js/core';
import { renderWithIcons } from '@dash/test/icons';
import { QueueFrame } from './QueueFrame';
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
    const list = screen.getByRole('listbox', { name: 'Delve queue' });
    const order = [...list.querySelectorAll("[role='option'], [role='separator']")].map((el) => (el.getAttribute('role') === 'separator' ? 'cut' : el.textContent));
    expect(order).toEqual(['a', 'cut', 'end of queue', 'held']);
    expect(within(list).getAllByRole('option')).toHaveLength(3);
  });
});
