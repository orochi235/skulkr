import { describe, expect, it } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ledgerOf, reviewCommitOf, writeLedger } from './ledger.mjs';
import { landedShaOf } from './scourCycles.mjs';
import { carriedAtOf, keptShareOf, moveForMissingFix, moveToMain } from './scourMove.mjs';
import { estimateOf } from './saturation.mjs';
import { project } from './scourTestKit.ts';

describe('carriedAtOf', () => {
  const changedSince = () => {
    const p = project(['src', 'lib']);
    writeFileSync(join(p.root, 'src', 'x.ts'), 'a\nb\nc\nd\n');
    p.git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qam', 'four lines');
    const reviewed = p.git('rev-parse', 'HEAD');
    writeFileSync(join(p.root, 'src', 'x.ts'), 'a\nb\nc\nD\n');
    p.git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qam', 'one line changes');
    const now = p.git('rev-parse', 'HEAD');
    const carried = { area: 'parent', commit: reviewed, occasions: [{ n: 1 }, { n: 2 }, { n: 3 }], after: 0 };
    return { ...p, reviewed, now, carried };
  };

  it("counts a receiver's inherited passes as before its code moved where a fix run of its donor landed since they reviewed it", () => {
    const p = changedSince();
    const runs = [{ n: 14, record: { area: 'parent', landing: `main fast-forwarded to ${p.now.slice(0, 10)}` } }];
    expect(carriedAtOf(p.root, p.carried, ['src/x.ts'], p.now, runs).after).toBe(3);
    // Another area's run is drift, as is a change with no run.
    expect(carriedAtOf(p.root, p.carried, ['src/x.ts'], p.now, [{ ...runs[0], record: { ...runs[0].record, area: 'other' } }])).toMatchObject({ after: 0, kept: 0.75 });
  });

  it('weighs inherited passes by the share of their lines still standing where the files drifted, and leaves untouched files alone', () => {
    const p = changedSince();
    expect(carriedAtOf(p.root, p.carried, ['src/x.ts'], p.now)).toMatchObject({ after: 0, kept: 0.75 });
    expect(carriedAtOf(p.root, { ...p.carried, kept: 0.5 }, ['src/x.ts'], p.now).kept).toBe(0.375);
    expect(carriedAtOf(p.root, p.carried, ['lib/x.ts'], p.now)).toBe(p.carried);
    // Three inherited passes on code three quarters of which stands count as two toward the pass limits.
    const receiver = { area: 'src', commit: p.now, files: ['src/x.ts'], occasions: [], defects: [], carried: carriedAtOf(p.root, p.carried, ['src/x.ts'], p.now) };
    expect(estimateOf(receiver).own).toBe(2);
  });
});

describe('moveForMissingFix', () => {
  /** A project whose `src` ledger reviews its first commit, then fix run 9 on `area` landing a fix of `id` on `main`. */
  const landedAfter = (area: string, id: string, receiver: object = {}) => {
    const p = project(['src', 'lib']);
    const reviewed = p.git('rev-parse', 'HEAD');
    writeLedger(p.cfg, { area: 'src', commit: reviewed, files: ['src/x.ts'], occasions: [{ n: 1 }, { n: 2 }], defects: [{ id: 'D1', sightings: [1, 2] }], ...receiver });
    writeFileSync(join(p.root, 'src', 'x.ts'), 'export const x = 2;\n');
    p.git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qam', 'fix run 9 lands');
    const tip = p.git('rev-parse', 'HEAD');
    const dir = join(p.cfg.state, 'scour', 'fix-9');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'record.json'), JSON.stringify({ run: 9, area, commit: reviewed, batches: [{ n: 1, branch: 'b', verify: { ok: true }, verdicts: [{ id, verdict: 'fixed', line: `[${id}] x: fixed abc1234` }] }], landing: `main fast-forwarded to ${tip.slice(0, 10)}`, landedAt: new Date().toISOString() }));
    return { ...p, reviewed, tip };
  };

  it("moves a ledger to main where it reviews code without a landed fix of one of its defects, restarting its passes", () => {
    const p = landedAfter('src', 'D1');
    const lines: string[] = [];
    expect(moveForMissingFix(p.cfg, p.root, 'src', (l: string) => lines.push(l))).not.toBeNull();
    const ledger = ledgerOf(p.cfg, 'src');
    expect(reviewCommitOf(ledger)).toBe(p.tip);
    expect(ledger.fixMoves).toEqual([expect.objectContaining({ run: 9, after: 2, from: p.reviewed, to: p.tip, changed: true })]);
    expect(lines[0]).toMatch(/without fix run 9's landing/);
    // Once moved, the landing is in what it reviews.
    expect(moveForMissingFix(p.cfg, p.root, 'src', () => {})).toBeNull();
  });

  it("moves a split's part whose carried defect its donor's run fixed after the part froze, as windease's throttle", () => {
    const p = landedAfter('lib', 'D7', { defects: [{ id: 'D1', sightings: [1, 2], carried: { area: 'lib', commit: 'x', id: 'D7', sightings: [1] } }] });
    // The donor's fix entry is read under its own ledger's identity.
    writeLedger(p.cfg, { area: 'lib', commit: p.reviewed, files: ['lib/x.ts'], occasions: [{ n: 1 }], defects: [{ id: 'D7', sightings: [1] }] });
    const receiver = ledgerOf(p.cfg, 'src');
    writeLedger(p.cfg, { ...receiver, defects: [{ ...receiver.defects[0], carried: { ...receiver.defects[0].carried, commit: p.reviewed } }] });
    expect(moveForMissingFix(p.cfg, p.root, 'src', () => {})).not.toBeNull();
    expect(reviewCommitOf(ledgerOf(p.cfg, 'src'))).toBe(p.tip);
  });

  it('leaves a ledger whose closing landing is already in what it reviews', () => {
    const p = landedAfter('src', 'D1');
    writeLedger(p.cfg, { ...ledgerOf(p.cfg, 'src'), commit: p.tip });
    expect(moveForMissingFix(p.cfg, p.root, 'src', () => {})).toBeNull();
  });

  it("reads the commit a landing took from either way main takes one", () => {
    expect(landedShaOf('main fast-forwarded to 2bd5b2955d and pushed to origin')).toBe('2bd5b2955d');
    expect(landedShaOf('landed with focus: main fast-forwarded to 2bd5b2955d')).toBe('2bd5b2955d');
    expect(landedShaOf('main merged the batch at 37a90b783e, since main moved during the landing')).toBe('37a90b783e');
    expect(landedShaOf('main merged e7e2699dc1 by hand (backfilled)')).toBe('e7e2699dc1');
    expect(landedShaOf('not fast-forwarded: main moved')).toBeNull();
  });
});

describe('moveToMain', () => {
  it("moves a ledger to main's tip, weighing its passes by the share of its lines still unchanged", () => {
    const p = project(['src', 'lib']);
    writeFileSync(join(p.root, 'src', 'x.ts'), 'a\nb\nc\nd\n');
    p.git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qam', 'four lines');
    const reviewed = p.git('rev-parse', 'HEAD');
    writeLedger(p.cfg, { area: 'src', commit: reviewed, files: ['src/x.ts'], occasions: [1, 2, 3, 4].map((n) => ({ n })), defects: [] });
    expect(moveToMain(p.cfg, p.root, 'src', () => {})).toBeNull();
    writeFileSync(join(p.root, 'src', 'x.ts'), 'a\nb\nc\nD\n');
    p.git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qam', 'one line changes');
    const tip = p.git('rev-parse', 'HEAD');
    expect(keptShareOf(p.root, reviewed, tip, ['src/x.ts'])).toBe(0.75);
    const lines: string[] = [];
    moveToMain(p.cfg, p.root, 'src', (l: string) => lines.push(l));
    const ledger = ledgerOf(p.cfg, 'src');
    expect(reviewCommitOf(ledger)).toBe(tip);
    expect(ledger.drifts).toEqual([{ after: 4, from: reviewed, to: tip, kept: 0.75 }]);
    expect(lines[0]).toMatch(/25% of its lines changed/);
    // Four passes on code three quarters of which still stands count as three toward the pass limits.
    expect(estimateOf(ledger).own).toBe(3);
    expect(estimateOf({ ...ledger, occasions: [...ledger.occasions, { n: 5 }] }).own).toBe(4);
  });
});
