import { describe, expect, it } from 'vitest';
import { revertedDefectsOf, revertedShasIn, trailerFixesOf, withLandingRead, withRevertedShasRead, withRevertsRead, withTrailersRead } from './scourReverts.mjs';
import { verdictIn } from './scourFixStatus.mjs';

const patch = (n: number, subject: string, body: string) =>
  `From ${String(n).repeat(40).slice(0, 40)} Mon Sep 17 00:00:00 2001\nFrom: skulkr <s@l>\nSubject: [PATCH ${n}/3] ${subject}\n\n${body}\n---\n a.ts | 1 +\n\ndiff --git a/a.ts b/a.ts\n`;

const MBOX = [
  patch(1, 'refuse a loop count that is not a\n whole number', 'Why.\n\nDefect: D4\n'),
  patch(2, 'hold a paused timeline at the end of its last lap', 'Why.\n\nDefect: D11, D12\n'),
  patch(3, 'Revert "hold a paused timeline at the end of its last lap"', 'This reverts commit 2222.\n'),
  patch(4, 'also fix D12 another way', 'Defect: D12\n'),
].join('');

describe('revertedDefectsOf', () => {
  it("names the defects whose only fix a revert takes back, matching folded subjects", () => {
    expect([...revertedDefectsOf(MBOX)]).toEqual(['D11']);
    expect(revertedDefectsOf(MBOX.split('From 3333')[0]).size).toBe(0);
  });
});

describe('withTrailersRead', () => {
  it('reads a defect the report gave no line for as fixed by the unreverted commit naming it, and leaves read verdicts alone', () => {
    const fixes = trailerFixesOf(MBOX);
    expect([...fixes]).toEqual([['D4', '1111111111'], ['D12', '4444444444']]);
    const [d4, d11, d12] = withTrailersRead([{ id: 'D4', verdict: null, line: null, sha: null }, { id: 'D11', verdict: null, line: null, sha: null }, { id: 'D12', verdict: 'not fixed', line: 'x', sha: null }], fixes);
    expect(d4).toMatchObject({ verdict: 'fixed', sha: '1111111111' });
    expect(verdictIn(d4!.line).verdict).toBe('fixed');
    expect(d11!.verdict).toBeNull();
    expect(d12!.verdict).toBe('not fixed');
  });
});

describe('withRevertsRead', () => {
  it('reads a reverted fixed verdict as not fixed, its line saying why', () => {
    const line = '[D11] paused timeline at the end of its last lap finishes while paused (scour): fixed a3c61e4c92';
    const [v, kept] = withRevertsRead([{ id: 'D11', verdict: 'fixed', line, sha: 'a3c61e4c92' }, { id: 'D4', verdict: 'fixed', line: '[D4] x (scour): fixed bbbbbbb', sha: 'bbbbbbb' }], new Set(['D11']));
    expect(v).toMatchObject({ verdict: 'not fixed', sha: null });
    expect(v!.line).toMatch(/\(scour\): not fixed \(a repair reverted its fix a3c61e4c92/);
    expect(verdictIn(v!.line).verdict).toBe('not fixed');
    expect(kept!.verdict).toBe('fixed');
  });
});

describe('withRevertedShasRead', () => {
  const D3 = 'a88782fa48' + '0'.repeat(30);
  const log = `Revert "make a delete a no-op"\n\nThis reverts commit ${D3}.\n\nRevert "unrelated"\n\nThis reverts commit ${'f'.repeat(40)}.\n`;
  const record = {
    run: 160,
    batches: [{ n: 1, verdicts: [
      { id: 'D3', verdict: 'fixed', line: '[D3] (scour): fixed a88782fa48 (guided)', sha: 'a88782fa48' },
      { id: 'D4', verdict: 'fixed', line: '[D4] (scour): fixed 52a2e7a06e (guided)', sha: '52a2e7a06e' },
    ] }],
  };

  it('reads the shas a log reverts', () => {
    expect([...revertedShasIn(log)]).toEqual([D3, 'f'.repeat(40)]);
  });

  it('reads a fixed verdict whose commit was reverted as not fixed, and keeps the rest', () => {
    const [v, kept] = withRevertedShasRead(record, revertedShasIn(log)).batches[0]!.verdicts;
    expect(v).toMatchObject({ id: 'D3', verdict: 'not fixed', sha: null });
    expect(v!.line).toBe('[D3] (scour): not fixed (its fix a88782fa48 was reverted before it landed)');
    expect(kept).toEqual(record.batches[0]!.verdicts[1]);
  });

  it('answers the record itself when nothing it fixed was reverted', () => {
    expect(withRevertedShasRead(record, new Set(['f'.repeat(40)]))).toBe(record);
  });
});

describe('withLandingRead', () => {
  const kept = { run: 187, landing: 'landed', batches: [{ n: 1, verdicts: [{ id: 'D23', verdict: 'fixed', sha: 'abc' }] }] };
  it('takes the batches its landing rewrote, so an ejected fix stays not fixed', () => {
    const landed = { ...kept, batches: [{ n: 1, verdicts: [{ id: 'D23', verdict: 'not fixed', sha: null }] }] };
    expect(withLandingRead(kept, landed)).toEqual({ ...kept, batches: landed.batches });
  });
  it('keeps the record when the landing left none on disk', () => {
    expect(withLandingRead(kept, undefined)).toBe(kept);
  });
});
