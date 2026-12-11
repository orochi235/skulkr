import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { liveDrainOf } from './scourCut.mjs';
import { splitHistoryOf, withFileLinesIn } from './scourSplitHistory.mjs';
import { drainSplitCut, splitQueueLines } from './scourSplitQueue.mjs';

const part = (area: string, parent: string, commit: string, carried: number) =>
  [area, { area, carried: { area: parent, commit }, defects: Array.from({ length: carried }, () => ({ carried: {} })) }] as [string, object];

describe('the split queue', () => {
  const dirs: string[] = [];
  afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

  it('reads a split back from its parts where no line records it, once per parent and commit', () => {
    const ledgers = [part('p_2', 'p', 'c1', 1), part('p_1', 'p', 'c1', 2), part('q_1', 'q', 'c2', 0), ['p_1.abcdef0123', { area: 'p_1', carried: { area: 'p', commit: 'c1' }, defects: [] }] as [string, object]];
    const recorded = [{ kind: 'delve', area: 'x' }, { kind: 'split', area: 'q', commit: 'c2', parts: ['q_1'], defects: 0 }];
    const born: Record<string, string> = { p_1: '2026-12-01T10:00:00Z', p_2: '2026-12-01T09:00:00Z', q_1: '2026-12-01T08:00:00Z' };
    const rows = splitHistoryOf(ledgers, recorded, (id) => born[id] ?? null);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ kind: 'split', area: 'q' });
    expect(rows[1]).toMatchObject({ kind: 'split', area: 'p', parts: ['p_1', 'p_2'], defects: 3, started: '2026-12-01T09:00:00Z', derived: true });
  });

  it("reads an older carry's moves back: its receiver's carried defects and the donor's files the receiver lists", () => {
    const ledgers = [
      ['old', { area: 'old', commit: 'c1', files: ['a/x.ts', 'o/y.ts'], defects: [] }],
      ['a', { area: 'a', commit: 'c2', files: ['a/x.ts', 'a/z.ts'], defects: [{ id: 'D4', carried: { area: 'old', commit: 'c1', id: 'D2' } }, { id: 'D5', carried: { area: 'else', commit: 'c1', id: 'D1' } }] }],
    ] as [string, object][];
    const [row] = splitHistoryOf(ledgers, [{ kind: 'split', moved: true, area: 'old', commit: 'c1', parts: ['a'], defects: 1 }], () => null);
    expect(row).toMatchObject({ retired: false, movesDerived: true, moves: [{ to: 'a', files: ['a/x.ts'], defects: [{ from: 'D2', to: 'D4' }] }] });
  });

  it("gives an older line's moved files their lines at the donor's commit, in one read, and leaves recorded ones be", () => {
    const old = { kind: 'split', commit: 'c1', moves: [{ to: 'a', files: ['a/x.ts', 'a/y.ts'], defects: [] }] };
    const recorded = { kind: 'split', commit: 'c2', moves: [{ to: 'b', files: ['b/x.ts'], fileLines: { 'b/x.ts': 5 }, defects: [] }] };
    const asked: string[][] = [];
    const rows = withFileLinesIn([old, recorded], (specs) => { asked.push(specs); return new Map([['c1:a/x.ts', 12]]); });
    expect(asked).toEqual([['c1:a/x.ts', 'c1:a/y.ts']]);
    expect(rows[0].moves[0].fileLines).toEqual({ 'a/x.ts': 12, 'a/y.ts': 0 });
    expect(rows[1]).toBe(recorded);
  });

  it('hands two carries from one donor ledger the defects each numbered, in order', () => {
    const carried = (id: string, from: string) => ({ id, carried: { area: 'old', commit: 'c1', id: from } });
    const ledgers = [['a', { area: 'a', commit: 'c0', files: [], defects: [carried('D12', 'D7'), carried('D10', 'D1'), carried('D11', 'D3')] }]] as [string, object][];
    const line = (defects: number, ended: string) => ({ kind: 'split', moved: true, area: 'old', commit: 'c1', parts: ['a'], defects, ended });
    const rows = splitHistoryOf(ledgers, [line(1, '2026-12-08'), line(2, '2026-12-07')], () => null);
    expect(rows.map((r: any) => r.moves[0].defects.map((d: any) => d.to))).toEqual([['D12'], ['D10', 'D11']]);
  });

  it('draws the cut under the rows above it, at the top when there are none', () => {
    const rows = [{ area: 'a', parts: ['a_1', 'a_2'], open: 3, held: null, run: true }, { area: 'b', parts: ['b_1'], open: 0, held: 'fix' }];
    const lines = splitQueueLines(rows);
    expect(lines.findIndex((l: string) => l.startsWith('── cut'))).toBe(2);
    expect(lines.at(-1)).toMatch(/^b\s+1\s+0\s+fix$/);
    expect(splitQueueLines(rows.slice(1)).findIndex((l: string) => l.startsWith('── cut'))).toBe(1);
  });

  it('ends at once with nothing above the cut, and lets its pid go', async () => {
    const state = mkdtempSync(join(tmpdir(), 'skulkr-split-cut-'));
    dirs.push(state);
    const cfg = { state, git: { main: 'main' }, saturate: {} };
    await drainSplitCut(cfg, { root: state, say: () => {}, pollMs: 1 });
    expect(liveDrainOf(cfg, 'split')).toBeNull();
  });
});
