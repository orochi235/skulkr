import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { BumpButtons } from './BumpButtons';

const ledger = { area: 'a', running: null, stopped: null };

describe('the Ignore checkbox', () => {
  it('sets the area off when checked and on when cleared, its priority kept', async () => {
    const onTier = vi.fn(async () => {});
    const { rerender } = render(<BumpButtons ledger={ledger} queue={[]} fixQueue={[]} onBump={async () => {}} onTier={onTier} />);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Ignore' }));
    expect(onTier).toHaveBeenLastCalledWith('a', 'off');
    await vi.waitFor(() => expect(screen.getByRole('checkbox', { name: 'Ignore' })).not.toBeDisabled());
    rerender(<BumpButtons ledger={ledger} queue={[]} fixQueue={[]} onBump={async () => {}} tier="off" onTier={onTier} />);
    expect(screen.getByRole('checkbox', { name: 'Ignore' })).toBeChecked();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Ignore' }));
    expect(onTier).toHaveBeenLastCalledWith('a', 'on');
  });

  it('sets a priority on an ignored area, leaving it ignored', () => {
    const onTier = vi.fn(async () => {});
    render(<BumpButtons ledger={ledger} queue={[]} fixQueue={[]} onBump={async () => {}} tier="off 2" onTier={onTier} />);
    expect(screen.getByRole('checkbox', { name: 'Ignore' })).toBeChecked();
    const slider = screen.getByRole('slider');
    expect(slider).not.toBeDisabled();
    expect(slider).toHaveAttribute('aria-valuenow', '2');
  });

  it('is not there without a way to set tiers', () => {
    render(<BumpButtons ledger={ledger} queue={[]} fixQueue={[]} onBump={async () => {}} />);
    expect(screen.queryByRole('checkbox')).toBeNull();
  });
});
