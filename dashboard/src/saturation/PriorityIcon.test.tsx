import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { AreaName } from './areaNames';
import { AreaTiersProvider } from './areaTiers';
import { UnmarkedNames } from './PriorityIcon';
import { PriorityCell, queueCells } from './QueueFrame';

afterEach(cleanup);
const tiers = { a: '1', b: 'off 4' };

describe("an area name's priority icon", () => {
  it("is its tier's, the default where no rule sets one, a set-aside ledger's its area's", () => {
    render(<AreaTiersProvider value={tiers}><AreaName id="a" /><AreaName id="b" /><AreaName id="c" /><AreaName id="a.0123456789" /></AreaTiersProvider>);
    expect(screen.getAllByRole('img').map((i) => i.getAttribute('aria-label'))).toEqual(['priority 1', 'priority 4', 'priority 3', 'priority 1']);
  });

  it('comes before the name', () => {
    render(<AreaTiersProvider value={tiers}><AreaName id="a" /></AreaTiersProvider>);
    expect(screen.getByText('a').firstElementChild).toContainElement(screen.getByRole('img'));
    expect(screen.getByText('a').lastChild).toHaveTextContent('a');
  });

  it('waits for the tiers', () => {
    render(<AreaName id="a" />);
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('is left to the priority column where a table has one', () => {
    render(<AreaTiersProvider value={tiers}>{queueCells(1, <AreaName id="a" />, null, { priority: <PriorityCell priority={1} /> })}<UnmarkedNames><AreaName id="b" /></UnmarkedNames></AreaTiersProvider>);
    expect(screen.getAllByRole('img')).toHaveLength(1);
  });
});
