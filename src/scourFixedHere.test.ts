import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ledgerOf, writeLedger } from './ledger.mjs';
import { fixedAtOf, fixedHereOf, lateSightingsOf, occasionCommitOf, withoutLate } from './scourFixedHere.mjs';
import { fixRunsIn } from './scourFixStatus.mjs';
import { unsightIn } from './scourUnsight.mjs';
import { project } from './scourTestKit.ts';

const ledger = {
  area: 'a', commit: 'c0', files: ['a/x.ts'], occasions: [1, 2, 3, 4].map((n) => ({ n, source: 'codex' })),
  spotFixes: [{ id: 'D2', after: 3, to: 'c3' }],
  fixMoves: [{ run: 7, after: 1, to: 'c1' }],
  defects: [
    { id: 'D1', firstOccasion: 1, sightings: [1, 2, 4], sources: { codex: [1, 2], claude: [4] } },
    { id: 'D2', firstOccasion: 2, sightings: [2, 3], sources: { codex: [2, 3] } },
  ],
};

describe('occasionCommitOf', () => {
  it('reads the commit each pass reviewed from the moves before it', () => {
    expect([1, 2, 3, 4].map((n) => occasionCommitOf(ledger, n))).toEqual(['c0', 'c1', 'c1', 'c3']);
  });
});

describe('withoutLate', () => {
  it('takes late sightings out of sightings and sources and keeps them on `late`', () => {
    const out = withoutLate(ledger, [{ id: 'D1', n: 4, run: 7 }, { id: 'D1', n: 2, run: 7 }]);
    expect(out.defects[0]).toMatchObject({ sightings: [1], sources: { codex: [1] }, late: [2, 4] });
    expect(out.defects[0].sources).not.toHaveProperty('claude');
    expect(out.defects[1]).toBe(ledger.defects[1]);
  });
});

describe('against a landed fix run', () => {
  /** A project whose `src` ledger reviewed its first commit at pass 1, then fix run 9 landing a fix of D1, the ledger
   *  moved to the landing after pass 2, and D1 sighted again at pass 3. */
  const landed = () => {
    const p = project(['src', 'lib']);
    const reviewed = p.git('rev-parse', 'HEAD');
    writeFileSync(join(p.root, 'src', 'x.ts'), 'export const x = 2;\n');
    p.git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qam', 'fix run 9 lands');
    const tip = p.git('rev-parse', 'HEAD');
    const dir = join(p.cfg.state, 'scour', 'fix-9');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'record.json'), JSON.stringify({ run: 9, area: 'src', commit: reviewed, batches: [{ n: 1, branch: 'b', verify: { ok: true }, verdicts: [{ id: 'D1', verdict: 'fixed', line: '[D1] x: fixed abc1234' }] }], landing: `main fast-forwarded to ${tip.slice(0, 10)}`, landedAt: new Date().toISOString() }));
    writeLedger(p.cfg, {
      area: 'src', commit: reviewed, files: ['src/x.ts'], occasions: [{ n: 1 }, { n: 2 }, { n: 3 }],
      fixMoves: [{ run: 9, after: 2, from: reviewed, to: tip, changed: true }], reviewAt: tip,
      defects: [{ id: 'D1', firstOccasion: 1, sightings: [1, 2, 3], sources: { codex: [1, 2, 3] } }, { id: 'D2', firstOccasion: 1, sightings: [1, 3], sources: { codex: [1, 3] } }],
    });
    return { ...p, reviewed, tip };
  };

  it('names a defect fixed where the commit reviewed holds its landing, and not before', () => {
    const p = landed();
    const ledger = ledgerOf(p.cfg, 'src');
    const runs = fixRunsIn(p.cfg);
    expect([...fixedAtOf(p.root, ledger, runs)]).toEqual([['D1', 9]]);
    expect([...fixedAtOf(p.root, ledger, runs, p.reviewed)]).toEqual([]);
    expect([...fixedHereOf(p.cfg, p.root, ledger)]).toEqual([['D1', 9]]);
  });

  it("finds only the sightings made on code holding the fix, and `unsight` takes them out", () => {
    const p = landed();
    expect(lateSightingsOf(p.root, ledgerOf(p.cfg, 'src'), fixRunsIn(p.cfg))).toEqual([{ id: 'D1', n: 3, run: 9 }]);
    expect(unsightIn(p.cfg, p.root, [], { dry: true }).changed).toEqual([{ id: 'src', sightings: 1, defects: 1 }]);
    expect(ledgerOf(p.cfg, 'src').defects[0].sightings).toEqual([1, 2, 3]);
    unsightIn(p.cfg, p.root);
    expect(ledgerOf(p.cfg, 'src').defects[0]).toMatchObject({ sightings: [1, 2], sources: { codex: [1, 2] }, late: [3] });
    expect(unsightIn(p.cfg, p.root).changed).toEqual([]);
  });

  it('names a defect ruled fixed in a commit the reviewed code holds, as a hand fix', () => {
    const p = landed();
    const ledger = ledgerOf(p.cfg, 'src');
    const rulings = [{ area: 'src', commit: p.reviewed, id: 'D2', ruling: 'fixed', in: p.tip.slice(0, 10), date: new Date().toISOString() }];
    expect([...fixedAtOf(p.root, ledger, fixRunsIn(p.cfg), p.tip, new Map(), rulings)]).toEqual([['D1', 9], ['D2', p.tip.slice(0, 10)]]);
    expect([...fixedAtOf(p.root, ledger, fixRunsIn(p.cfg), p.reviewed, new Map(), rulings)]).toEqual([]);
  });
});
