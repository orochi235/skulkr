import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueuePlaces } from './QueuePlaces';

afterEach(cleanup);

describe('QueuePlaces', () => {
  const places = [{ queue: 'delve', place: 3, above: true }, { queue: 'fix', place: 'now', above: true }] as const;

  it('shows the queue a place is in when it is clicked', () => {
    const onShow = vi.fn();
    render(<QueuePlaces places={places} onShow={onShow} />);
    fireEvent.click(screen.getByText('fixing'));
    fireEvent.click(screen.getByText('delve #3'));
    expect(onShow.mock.calls).toEqual([['fix'], ['delve']]);
  });

  it('offers no click without a handler', () => {
    render(<QueuePlaces places={places} />);
    expect(screen.queryAllByRole('button')).toEqual([]);
  });
});
