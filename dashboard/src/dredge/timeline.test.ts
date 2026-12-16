import { describe, expect, it } from 'vitest';
import type { CorpusRow } from './corpus';
import { countAt, lineKeysOf, MOST_LINES, OTHER, timelineOf } from './timeline';

const row = (category: string, foundAt: number | null, closedAt: number | null = null): CorpusRow => ({
  key: `${category}/${foundAt}`, area: 'a', id: 'D1', claim: '', where: '', severity: 'medium', sightings: 1, state: closedAt ? 'closed' : 'open',
  reason: null, category, registry: null, cause: null, scenario: null, size: null, foundAt, closedAt,
});

describe('the timeline', () => {
  it('gives the most numerous categories a line each and folds the rest into other', () => {
    const rows = Array.from({ length: 10 }, (_, i) => Array.from({ length: 10 - i }, () => row(`c${i}`, 1))).flat();
    const keys = lineKeysOf(rows);
    expect(keys).toHaveLength(MOST_LINES);
    expect(keys.slice(0, 2)).toEqual(['c0', 'c1']);
    expect(keys.at(-1)).toBe(OTHER);
    expect(lineKeysOf([row('x', 1), row('y', 1), row('y', 2)])).toEqual(['y', 'x']);
  });

  it('counts each line cumulatively by the chosen date, rows of one instant as one step', () => {
    const rows = [row('x', 10, 40), row('x', 10), row('y', 20, 30), row('x', 30), row('z', null)];
    const t = timelineOf(rows, 'found', ['x', 'y', OTHER]);
    expect(t.lines).toEqual([
      { key: 'x', steps: [{ at: 10, count: 2 }, { at: 30, count: 3 }] },
      { key: 'y', steps: [{ at: 20, count: 1 }] },
    ]);
    expect([t.from, t.to, t.undated]).toEqual([10, 30, 1]);
    expect([countAt(t.lines[0]!, 5), countAt(t.lines[0]!, 10), countAt(t.lines[0]!, 29), countAt(t.lines[0]!, 99)]).toEqual([0, 2, 2, 3]);
    const closed = timelineOf(rows, 'closed', ['x', 'y']);
    expect(closed.lines.map((l) => [l.key, l.steps])).toEqual([['x', [{ at: 40, count: 1 }]], ['y', [{ at: 30, count: 1 }]]]);
    expect(closed.undated).toBe(0);
  });
});
