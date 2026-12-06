import { describe, expect, it } from 'vitest';
import { freshnessOf, lastLineAtOf, lastMovedOf } from './Pulse';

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
