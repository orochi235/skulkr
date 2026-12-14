import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
import { renderWithIcons } from '@dash/test/icons';
import { SaturationTag } from './SaturationTag';
import type { ListedLedger } from './saturation.types';

afterEach(cleanup);

const listed = (id: string, open: number, costUsd: number) =>
  ({ id, area: id, counts: { open }, limit: { usd: 10, goingUsd: 1 }, costUsd, nextUsd: 2, occasions: 4, unseen: 1 }) as unknown as ListedLedger;

describe('SaturationTag', () => {
  it("shows an area's saturation as the queue's saturation column reads it", () => {
    const a = listed('a', 1, 5);
    renderWithIcons(<SaturationTag ledger={a} ledgers={[a, listed('b', 0, 1)]} />);
    expect(screen.getByTitle(/Saturation/).textContent).toMatch(/^11%/);
    expect(screen.getByRole('img', { name: 'saturated' })).toBeTruthy();
  });

  it('shows a dash where the area has no saturation, or no ledger', () => {
    renderWithIcons(<SaturationTag ledger={undefined} ledgers={[]} />);
    const tag = screen.getByTitle(/Saturation/);
    expect(tag.textContent).toBe('–');
    expect(tag.hasAttribute('data-empty')).toBe(true);
  });
});
