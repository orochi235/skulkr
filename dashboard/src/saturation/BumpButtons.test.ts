import { describe, expect, it } from 'vitest';
import { bumpBlockOf } from './BumpButtons';
import type { FixQueueRow, SaturationLedger } from './saturation.types';

const ledger = (over: Partial<SaturationLedger> = {}) => ({ id: 'a', area: 'a', running: null, stopped: null, ...over }) as SaturationLedger;
const row = (area: string, running = false) => ({ area, running }) as FixQueueRow;

describe('bumpBlockOf', () => {
  it('lets an area queued behind others bump in both queues', () => {
    expect(bumpBlockOf(ledger(), ['b', 'a'], [row('b')])).toEqual({ delve: null, fix: null });
  });

  it('turns a button off where the area heads that queue already, a running fix row not counted', () => {
    expect(bumpBlockOf(ledger(), ['a'], [row('b', true), row('a')])).toEqual({ delve: 'First in the delve queue', fix: 'First in the fix queue' });
  });

  it('turns the delve button off for a stopped area, saying why, and both off for a live run', () => {
    expect(bumpBlockOf(ledger({ stopped: 'saturated' }), ['b'], []).delve).toBe('Not in the delve queue: saturated');
    expect(bumpBlockOf(ledger({ running: { does: 'fix' } as SaturationLedger['running'] }), ['a'], []).fix).toBe('Fixing now');
    expect(bumpBlockOf(ledger({ running: { does: 'delve' } as SaturationLedger['running'] }), ['b'], []).delve).toBe('Delving now');
  });

  it('reads only a delve as delving: a fold holding the area leaves it bumpable in the queue it keeps its place in', () => {
    expect(bumpBlockOf(ledger({ running: { does: 'fold' } as SaturationLedger['running'] }), ['b', 'a'], []).delve).toBeNull();
  });
});
