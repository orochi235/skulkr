import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { AreaName } from './areaNames';
import { AreaTiersProvider } from './areaTiers';
import { UnmarkedNames } from './PriorityIcon';
import { PriorityCell, queueCells } from './QueueFrame';

afterEach(cleanup);
const tiers = { a: '1', b: 'off 4' };

describe("an area name's priority icon", () => {
  it("follows the name, the default where no rule sets one, a set-aside ledger's its area's", () => {
    render(<AreaTiersProvider value={tiers}><AreaName id="a" /><AreaName id="b" /><AreaName id="c" /><AreaName id="a.0123456789" /></AreaTiersProvider>);
    expect(screen.getAllByRole('img').map((i) => i.getAttribute('aria-label'))).toEqual(['priority 1', 'priority 4', 'priority 3', 'priority 1']);
  });

  it('comes before the name as a run card titles it', () => {
    render(<AreaTiersProvider value={tiers}><AreaName id="a" leadMark /></AreaTiersProvider>);
    expect(screen.getAllByRole('img')).toHaveLength(1);
    expect(screen.getByRole('img').compareDocumentPosition(screen.getByText('a')) & Node.DOCUMENT_POSITION_CONTAINED_BY).toBe(0);
    expect(screen.getByText('a').firstElementChild).toContainElement(screen.getByRole('img'));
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
