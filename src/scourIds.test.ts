import { describe, expect, it } from 'vitest';
import { aliasesFor, computedIdsFor, currentIdFor, formerIdsFrom, partitionAreaFor, slotFor } from './scourIds.mjs';

describe('scour ids', () => {
  const renames = { 'text_3': 'text.runs', 'apps.chart.src.part2': 'apps.chart.theming' };

  it('maps every former id to the id it has now, following a name renamed again', () => {
    const former = formerIdsFrom({ text_3: 'text.lines' }, { 'text.runs': 'text.lines', 'text.old': 'text.runs' });
    expect(former).toEqual({ text_3: 'text.lines', 'text.runs': 'text.lines', 'text.old': 'text.lines' });
    expect(currentIdFor(former, 'text.old')).toBe('text.lines');
    expect(currentIdFor(former, 'text.lines')).toBe('text.lines');
    expect(currentIdFor(former, 'constructor')).toBe('constructor');
    expect(aliasesFor(former, 'text.lines')).toEqual(['text.old', 'text.runs', 'text_3']);
  });

  it('takes no live id for a former one, and stops a chain at one', () => {
    const live = new Set(['text.runs', 'plot.gantt']);
    expect(formerIdsFrom({}, { 'plot.gantt': 'plot.part1_2', 'text.old': 'text.runs', 'text.runs': 'text_3' }, live))
      .toEqual({ 'text.old': 'text.runs' });
  });

  it('looks a partition area up through the table rather than parsing the id', () => {
    expect(slotFor(renames, 'text.runs')).toBe('text_3');
    expect(partitionAreaFor(renames, 'text.runs')).toBe('text');
    expect(partitionAreaFor(renames, 'apps.chart.theming')).toBe('apps.chart.src.part2');
    expect(partitionAreaFor(renames, 'stroke_2')).toBe('stroke');
    expect(partitionAreaFor(renames, 'stroke')).toBe('stroke');
  });

  it("gives the dashboard each area's computed id and partition area where either is not its id", () => {
    expect(computedIdsFor(renames, ['text.runs', 'stroke_2', 'stroke', 'apps.chart.theming'])).toEqual({
      'text.runs': { slot: 'text_3', partition: 'text' },
      stroke_2: { slot: 'stroke_2', partition: 'stroke' },
      'apps.chart.theming': { slot: 'apps.chart.src.part2', partition: 'apps.chart.src.part2' },
    });
  });
});
