import { describe, expect, it } from 'vitest';
import { ancestorIdsOf, ledgerTreeOf, type LedgerTreeNode } from './ledgerTree';
import { listedLedgerOf } from './fixStatus';
import type { ListedLedger } from './saturation.types';

const ledger = (id: string, distinct: number, unseen: number | null, area = id): ListedLedger => listedLedgerOf({
  id, area, commit: '9c4522d63555ec5f264441bcef4cd6a1917eac02', files: 1, occasions: 2, sources: { claude: 2 },
  costUsd: 1, distinct, total: null, unseen, nextNew: null, nextUsd: null, lines: null, defectsPerKloc: null, unseenPerKloc: null, limit: { usd: 1.5, times: null, goingUsd: null, text: '$1.50' }, usdPerKloc: null, passes: [], stopped: null, updated: null, defects: [], running: null,
});

const shape = (nodes: readonly LedgerTreeNode[]): unknown => nodes.map((n) => [n.label, n.defects, n.unseen, ...(n.children.length ? [shape(n.children)] : [])]);

describe('ledgerTreeOf', () => {
  it('nests areas by their dotted parts, totals each branch, and merges a branch that only leads to one row, leaving set-asides out', () => {
    const tree = ledgerTreeOf([
      ledger('apps.chart', 1, 2), ledger('apps.chart.src.part1', 2, null), ledger('apps.chart.src.part2', 3, 0.5),
      ledger('core.canvas.nodeShapes', 6, 8.3), ledger('core.canvas.nodeShapes.9c4522d635', 4, null, 'core.canvas.nodeShapes'),
    ]);
    expect(shape(tree)).toEqual([
      ['apps.chart', 6, 2.5, [['src', 5, 0.5, [['part1', 2, null], ['part2', 3, 0.5]]]]],
      ['core.canvas.nodeShapes', 6, 8.3],
    ]);
    expect(tree[0]!.id).toBe('apps.chart');
    expect([tree[0]!.within, tree[0]!.children[0]!.within, tree[1]!.within]).toEqual([2, 2, 0]);
    expect(ancestorIdsOf(tree, 'apps.chart.src.part2')).toEqual(['apps.chart', 'apps.chart.src']);
    expect(ancestorIdsOf(tree, 'core.canvas.nodeShapes.9c4522d635')).toEqual([]);
  });

  it("nests named areas by their names, each row keeping its area's id", () => {
    const names: Record<string, string> = { 'd.part1_1': 'd_1', 'd.part1_2': 'd_2', 'd.part2_1': 'd_3' };
    const tree = ledgerTreeOf([ledger('d.part1_1', 1, null), ledger('d.part1_2', 2, null), ledger('d.part2_1', 3, null)], [], (id) => names[id] ?? id);
    expect(shape(tree)).toEqual([['d', 6, null, [['part 1', 1, null], ['part 2', 2, null], ['part 3', 3, null]]]]);
    expect(tree[0]!.children.map((n) => n.id)).toEqual(['d.part1_1', 'd.part1_2', 'd.part2_1']);
  });

  it('sums open and fixed defects up the tree', () => {
    const tree = ledgerTreeOf([ledger('a.x', 3, null), ledger('a.y', 2, null)]);
    expect([tree[0]!.open, tree[0]!.fixed]).toEqual([tree[0]!.children[0]!.open + tree[0]!.children[1]!.open, tree[0]!.children[0]!.fixed + tree[0]!.children[1]!.fixed]);
  });

  it('gives every area a row, those with no ledger counting none', () => {
    const tree = ledgerTreeOf([ledger('core.canvas', 2, 1)], ['core.canvas', 'core.canvas.deps', 'geom.paths']);
    expect(tree.map((n) => [n.id, n.label, n.ledgers, n.area])).toEqual([['core.canvas', 'core.canvas', 1, true], ['geom.paths', 'geom.paths', 0, true]]);
    expect(tree[0]!.children.map((n) => [n.id, n.ledgers, n.ledger])).toEqual([['core.canvas.deps', 0, null]]);
    expect(tree.map((n) => n.within)).toEqual([1, 0]);
  });
});
