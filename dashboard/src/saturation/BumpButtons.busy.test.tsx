import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { BumpButtons } from './BumpButtons';

const at = (area: string) => ({ area, running: null, stopped: null });

describe('a pending bump', () => {
  it('holds only the area it was asked for, not the next one the panel shows', () => {
    const pending = () => new Promise<void>(() => {});
    const queue = ['x', 'a', 'b'];
    const { rerender } = render(<BumpButtons ledger={at('a')} queue={queue} fixQueue={[]} onBump={pending} queues={['delve']} />);
    fireEvent.click(screen.getByRole('button', { name: 'Scour' }));
    expect(screen.getByRole('button', { name: /Scour/ })).toBeDisabled();
    rerender(<BumpButtons ledger={at('b')} queue={queue} fixQueue={[]} onBump={pending} queues={['delve']} />);
    expect(screen.getByRole('button', { name: 'Scour' })).not.toBeDisabled();
    rerender(<BumpButtons ledger={at('a')} queue={queue} fixQueue={[]} onBump={pending} queues={['delve']} />);
    expect(screen.getByRole('button', { name: /Scour/ })).toBeDisabled();
  });
});
