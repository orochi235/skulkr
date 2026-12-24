import { describe, expect, it } from 'vitest';
import { freshnessOf, lastLineAtOf, lastMovedOf, staleLast } from './Pulse';

const stamp = (iso: string) => ({ asOf: Date.parse(iso) }) as Parameters<typeof freshnessOf>[1];
const job = (at: string | null) => ({ key: 'b1', step: 'fix', at, line: null, progress: null });

describe('lastMovedOf', () => {
  it('takes the newest of the run log’s last line and each job’s log', () => {
    const log = ['2026-12-06T10:00:00.000Z fix 3 on src', '2026-12-06T10:05:00.000Z batch 1 out'];
    expect(lastMovedOf({ log, jobs: [job('2026-12-06T10:09:00.000Z'), job(null)] })).toBe('2026-12-06T10:09:00.000Z');
    expect(lastMovedOf({ log, jobs: [job('2026-12-06T10:01:00.000Z')] })).toBe('2026-12-06T10:05:00.000Z');
  });

  it('is null before anything moved', () => {
    expect(lastMovedOf({ log: [], jobs: [job(null)] })).toBeNull();
    expect(lastMovedOf({ log: ['no time here'], jobs: [] })).toBeNull();
  });
});

describe('lastLineAtOf', () => {
  it('takes the newest line, whatever the order', () => {
    expect(lastLineAtOf(['2026-12-06T10:05:00.000Z b', '2026-12-06T10:01:00.000Z a'])).toBe('2026-12-06T10:05:00.000Z');
    expect(lastLineAtOf([])).toBeNull();
  });
});

describe('freshnessOf', () => {
  it('reads fresh under two minutes, quiet under ten, stale past', () => {
    const at = '2026-12-06T10:00:00.000Z';
    expect(freshnessOf(at, stamp('2026-12-06T10:01:59.000Z'))).toBe('fresh');
    expect(freshnessOf(at, stamp('2026-12-06T10:09:59.000Z'))).toBe('quiet');
    expect(freshnessOf(at, stamp('2026-12-06T10:10:00.000Z'))).toBe('stale');
  });
});

describe('staleLast', () => {
  it('drops cards not updated in over 30 minutes below the rest, the longest quiet last', () => {
    const at: Record<string, string | null> = {
      hung: '2026-12-24T09:00:00.000Z', live: '2026-12-24T11:59:00.000Z', quiet: '2026-12-24T11:20:00.000Z',
      half: '2026-12-24T11:30:00.000Z', unknown: null,
    };
    expect(staleLast(Object.keys(at), (c) => at[c]!, Date.parse('2026-12-24T12:00:00.000Z'))).toEqual(['live', 'half', 'unknown', 'quiet', 'hung']);
  });
});
