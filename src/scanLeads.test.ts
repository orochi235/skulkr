import { describe, expect, it } from 'vitest';
import { checkedFindings, mergeLeads } from './scanLeads.mjs';

const section = (claim: string, where: string, severity = 'medium') => `## ${claim}\n- where: ${where}\n- scenario: s\n- severity: ${severity}\n`;
const files = ['src/a.ts', 'src/deep/b.ts'];
const check = (where: string) => checkedFindings(section('c', where), { files, linesOf: () => 40 });

describe('checkedFindings', () => {
  it.each([
    ['src/a.ts:12 (f)', 'src/a.ts', 12],
    ['src/a.ts:12-20', 'src/a.ts', 12],
    ['**`src/a.ts:12`** (`f`)', 'src/a.ts', 12],
    ['`src/a.ts` line 12', 'src/a.ts', 12],
    ['src/a.ts#L12', 'src/a.ts', 12],
    ['src/a.ts, line 12', 'src/a.ts', 12],
    ['`src/a.ts`, lines 12-20', 'src/a.ts', 12],
    ['deep/b.ts:40', 'src/deep/b.ts', 40],
  ])('keeps a finding at %s', (where, file, line) => {
    const { kept, dropped } = check(where);
    expect(dropped).toEqual([]);
    expect(kept).toEqual([expect.objectContaining({ claim: 'c', where, file, line, severity: 'medium' })]);
  });

  it.each([
    ['lib/other.ts:3', 'cites no file of the area'],
    ['src/a.ts (f)', 'cites no line'],
    ['src/a.ts:90', 'src/a.ts has 40 lines, not 90'],
  ])('drops a finding at %s: %s', (where, why) => {
    expect(check(where)).toEqual({ kept: [], dropped: [{ claim: 'c', where, why }] });
  });
});

const found = (claim: string, line: number, { file = 'src/a.ts', severity = 'low', body = 'b' } = {}) => ({ claim, where: `${file}:${line}`, body, severity, file, line });
const merged = (...passes: ReturnType<typeof found>[][]) => mergeLeads(passes.map((findings, i) => ({ pass: i + 1, findings })));

describe('mergeLeads', () => {
  const one = 'parseUnit throws on an empty string';
  const two = 'an empty string makes parseUnit throw';

  it('joins two passes\' findings ten lines apart that say the same thing in other words', () => {
    const leads = merged([found(one, 10, { severity: 'low', body: 'the longer body' })], [found(two, 20, { severity: 'high' })]);
    expect(leads).toEqual([{ ...found(one, 10, { severity: 'high', body: 'the longer body' }), id: 'L1', passes: [1, 2], claims: [one, two] }]);
  });

  it('keeps apart findings further off, in another file, or about something else', () => {
    expect(merged([found(one, 10)], [found(two, 21)])).toHaveLength(2);
    expect(merged([found(one, 10)], [found(two, 10, { file: 'src/b.ts' })])).toHaveLength(2);
    expect(merged([found(one, 10)], [found('the resize listener is never removed', 10)])).toHaveLength(2);
  });

  it('joins two findings worded the same, however short', () => {
    expect(merged([found('x is y', 10)], [found('x is y', 10)])).toHaveLength(1);
  });

  it('never joins two findings of one pass', () => {
    expect(merged([found(one, 10), found(two, 10)])).toHaveLength(2);
    expect(merged([found(one, 10)], [found(one, 10), found(two, 10)]).map((l) => l.passes)).toEqual([[1, 2], [2]]);
  });

  it('numbers leads by file, then line', () => {
    const leads = merged([found('zeta leaks', 30), found('alpha hangs', 5, { file: 'src/b.ts' })], [found('gamma drops', 4)]);
    expect(leads.map((l) => [l.id, l.file, l.line])).toEqual([['L1', 'src/a.ts', 4], ['L2', 'src/a.ts', 30], ['L3', 'src/b.ts', 5]]);
  });
});
