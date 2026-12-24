import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { writeLedger } from './ledger.mjs';
import { fixWorkOf } from './scourFixQueue.mjs';
import { fixShelfOf } from './scourFixStatus.mjs';
import { fixBatchesFor } from './scourFix.mjs';
import { heldIn, heldLinesOf, mainCommitOf, ruleDefects, rulingsFileOf, rulingsOn, rulingsUnder, withSymptoms } from './scourRulings.mjs';
import { gitIn } from './batch.mjs';
import { project } from './scourTestKit.ts';

beforeAll(() => {
  Object.assign(process.env, { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' });
});

const setUp = () => {
  const { cfg, git, root } = project();
  const defect = (k: number) => ({ id: `D${k}`, claim: `claim ${k}`, where: `src/f.ts:${k}`, sightings: [1] });
  const ledger = { area: 'src', commit: git('rev-parse', 'main'), files: ['src/f.ts'], occasions: Array.from({ length: 10 }, () => ({})), defects: Array.from({ length: 4 }, (_, k) => defect(k + 1)) };
  writeLedger(cfg, ledger);
  // Fix run 1 answered every defect with a question.
  const run = (n: number, started: string) => ({ n, dir: '/nowhere', jobs: [], record: { area: 'src', ledgerCommit: ledger.commit, started, finished: started, batches: [{ n: 1, commits: 0, verdicts: ledger.defects.map((d) => ({ id: d.id, verdict: 'question', line: `${d.id} (scour): question — which way?` })) }] } });
  return { cfg, git, root, ledger, run };
};

describe('scour rule', () => {
  it('commits each ruling to the record, and the shelf and the fix queue read it over the fix run\'s question', () => {
    const { cfg, git, root, ledger, run } = setUp();
    const runs = [run(1, '2026-01-01T00:00:00.000Z')];
    ruleDefects(cfg, root, ledger, ['D1'], 'dismiss', { why: 'by design', where: undefined }, () => {});
    ruleDefects(cfg, root, ledger, ['D2'], 'filed', { why: 'needs a design', where: 'docs/TODO.md' }, () => {});
    ruleDefects(cfg, root, ledger, ['D3'], 'fix', { why: 'do it the CSS way', where: undefined }, () => {});
    expect(git('log', '--format=%s')).toMatch(/^rule fix on scour src D3\nrule filed on scour src D2\nrule dismiss on scour src D1\n/);
    expect(git('status', '--porcelain')).toBe('');
    expect(readFileSync(join(root, rulingsFileOf(cfg)), 'utf8').trim().split('\n')).toHaveLength(3);

    const shelf = fixShelfOf(cfg, ledger, runs, {}, new Map(), null, rulingsOn(ledger, rulingsUnder(cfg, root)));
    expect(shelf?.statuses.D1).toMatchObject({ status: 'not a defect', verified: true, verdict: 'question', why: 'by design', run: 1 });
    expect(shelf?.statuses.D2).toMatchObject({ status: 'filed', why: 'needs a design (filed in docs/TODO.md)', ruled: { ruling: 'filed', in: 'docs/TODO.md' } });
    expect(shelf?.statuses.D3).toMatchObject({ status: 'to fix', verdict: 'question' });
    expect(shelf?.statuses.D4).toMatchObject({ status: 'question' });
    // D3 back to fix and D4 still a question are open; dismissed D1 and filed D2 are not.
    expect(fixWorkOf(cfg, 'src', runs, new Map(), rulingsUnder(cfg, root))?.open).toBe(2);
  });

  it('shows defects one fix ruling named together as symptoms of one cause, and one named alone as to fix', () => {
    const { cfg, root, ledger } = setUp();
    ruleDefects(cfg, root, ledger, ['D1', 'D3'], 'fix', { why: 'reject at the parser', where: undefined }, () => {});
    ruleDefects(cfg, root, ledger, ['D2'], 'fix', { why: 'on its own', where: undefined }, () => {});
    const shelf = () => fixShelfOf(cfg, ledger, [], {}, new Map(), null, rulingsOn(ledger, rulingsUnder(cfg, root)));
    expect(shelf()?.statuses.D1).toMatchObject({ status: 'symptom', cause: { id: 'F1', ids: ['D1', 'D3'] }, why: 'reject at the parser' });
    expect(shelf()?.statuses.D3).toMatchObject({ status: 'symptom', cause: { id: 'F1', ids: ['D1', 'D3'] } });
    expect(shelf()?.statuses.D2).toMatchObject({ status: 'to fix' });
    // One fix, one piece of work: D1 and D3 count once beside D2 and D4, and its id rules on both.
    const ruled = () => rulingsOn(ledger, rulingsUnder(cfg, root));
    expect(shelf()?.causes).toEqual([{ id: 'F1', ids: ['D1', 'D3'], why: 'reject at the parser' }]);
    expect(fixWorkOf(cfg, 'src', [], new Map(), rulingsUnder(cfg, root))?.open).toBe(3);
    expect(withSymptoms(['F1', 'D3', 'D2'], ruled())).toEqual(['D1', 'D3', 'D2']);
    expect(withSymptoms(['F2'], ruled())).toEqual(['F2']);
    expect(fixBatchesFor(cfg, root, 'src', ledger, { defects: 'D3' }).batches[0].defects.map((d: { id: string }) => d.id).sort()).toEqual(['D1', 'D3']);
    // Ruled again on its own, D3 leaves the cause, and D1 is no longer one of several.
    ruleDefects(cfg, root, ledger, ['D3'], 'dismiss', { why: 'by design', where: undefined }, () => {});
    expect(shelf()?.statuses.D1).toMatchObject({ status: 'to fix' });
  });

  it('closes a defect ruled fixed outside a fix run, naming the commit', () => {
    const { cfg, root, ledger, run } = setUp();
    const runs = [run(1, '2026-01-01T00:00:00.000Z')];
    ruleDefects(cfg, root, ledger, ['D1', 'D2'], 'fixed', { why: 'fixed by hand', where: 'weasel abc1234' }, () => {});
    const shelf = fixShelfOf(cfg, ledger, runs, {}, new Map(), null, rulingsOn(ledger, rulingsUnder(cfg, root)));
    expect(shelf?.statuses.D1).toMatchObject({ status: 'fixed', verified: true, why: 'fixed by hand (fixed in weasel abc1234)', ruled: { ruling: 'fixed', in: 'weasel abc1234' } });
    expect(fixWorkOf(cfg, 'src', runs, new Map(), rulingsUnder(cfg, root))?.open).toBe(2);
  });

  it('gives way to a fix run started after it, and the last ruling on a defect stands', () => {
    const { cfg, root, ledger, run } = setUp();
    ruleDefects(cfg, root, ledger, ['D1'], 'dismiss', { why: 'first', where: undefined }, () => {});
    ruleDefects(cfg, root, ledger, ['D1'], 'fix', { why: 'second', where: undefined }, () => {});
    const rulings = rulingsOn(ledger, rulingsUnder(cfg, root));
    expect(rulings.D1).toMatchObject({ ruling: 'fix', why: 'second' });
    const later = fixShelfOf(cfg, ledger, [run(2, '2999-01-01T00:00:00.000Z')], {}, new Map(), null, rulings);
    expect(later?.statuses.D1).toMatchObject({ status: 'question', run: 2 });
  });

  it('leaves a batch out in a run that has no record yet holding what it was handed, whatever was ruled since', () => {
    const { cfg, root, ledger } = setUp();
    const live = { n: 2, dir: '/nowhere', jobs: ['src~b1'], record: null, started: '2026-01-01T00:00:00.000Z' };
    const before = fixShelfOf(cfg, ledger, [live], {}, new Map(), null, {});
    ruleDefects(cfg, root, ledger, ['D1'], 'dismiss', { why: 'by design', where: undefined }, () => {});
    const shelf = fixShelfOf(cfg, ledger, [live], {}, new Map(), null, rulingsOn(ledger, rulingsUnder(cfg, root)));
    expect(before?.statuses.D1).toMatchObject({ status: 'fixing', run: 2 });
    expect(shelf?.statuses.D1).toMatchObject({ status: 'fixing', run: 2 });
  });

  it('lists what still awaits a ruling, and nothing once every defect is ruled', () => {
    const { cfg, root, ledger, run } = setUp();
    const runs = [run(1, '2026-01-01T00:00:00.000Z')];
    const shelf = () => fixShelfOf(cfg, ledger, runs, {}, new Map(), null, rulingsOn(ledger, rulingsUnder(cfg, root)));
    ruleDefects(cfg, root, ledger, ['D1', 'D2', 'D3'], 'dismiss', { why: 'by design', where: undefined }, () => {});
    expect(heldIn(ledger, shelf())).toEqual(['D4  question (fix run 1): claim 4', '    where: src/f.ts:4', '    fixer: which way?']);
    ruleDefects(cfg, root, ledger, ['D4'], 'dismiss', { why: 'by design', where: undefined }, () => {});
    expect(heldIn(ledger, shelf())).toEqual([]);
    expect(heldLinesOf(ledger, shelf())).toEqual(['src: nothing awaits a ruling']);
  });

  it('refuses an unknown defect, an unknown ruling, no reason, and a filing with nowhere', () => {
    const { cfg, root, ledger } = setUp();
    expect(() => ruleDefects(cfg, root, ledger, ['D9'], 'fix', { why: 'x', where: undefined }, () => {})).toThrow(/no defect D9/);
    expect(() => ruleDefects(cfg, root, ledger, ['D1'], 'close', { why: 'x', where: undefined }, () => {})).toThrow(/one of fix, dismiss, filed, fixed/);
    expect(() => ruleDefects(cfg, root, ledger, ['D1'], 'fix', { why: undefined, where: undefined }, () => {})).toThrow(/--why/);
    expect(() => ruleDefects(cfg, root, ledger, ['D1'], 'filed', { why: 'x', where: undefined }, () => {})).toThrow(/--in/);
    expect(() => ruleDefects(cfg, root, ledger, ['D1'], 'fixed', { why: 'x', where: undefined }, () => {})).toThrow(/--in/);
    expect(rulingsUnder(cfg, root)).toEqual([]);
  });

  it('gives a carried defect with no ruling of its own the last ruling on the defect it was in its donor', () => {
    const rulings = [
      { area: 'old', commit: 'c1', id: 'D3', ruling: 'dismiss', why: 'first', date: '1' },
      { area: 'old', commit: 'c1', id: 'D3', ruling: 'fix', why: 'the CSS way', date: '2' },
      { area: 'old', commit: 'c0', id: 'D4', ruling: 'dismiss', why: 'an earlier ledger', date: '3' },
      { area: 'new', commit: 'c2', id: 'D2', ruling: 'filed', why: 'its own', in: 'x', date: '4' },
    ];
    const ledger = {
      area: 'new', commit: 'c2', defects: [
        { id: 'D1', carried: { area: 'old', commit: 'c1', id: 'D3' } },
        { id: 'D2', carried: { area: 'old', commit: 'c1', id: 'D3' } },
        { id: 'D3', carried: { area: 'old', commit: 'c1', id: 'D4' } },
      ],
    };
    const on = rulingsOn(ledger, rulings);
    expect(on.D1).toMatchObject({ id: 'D1', ruling: 'fix', why: 'the CSS way' });
    expect(on.D2).toMatchObject({ ruling: 'filed', why: 'its own' });
    expect(on.D3).toBeUndefined();
  });
});

describe('a fixed ruling', () => {
  it('names a commit on main, by its full sha', () => {
    const { cfg, git, root } = setUp();
    const full = git('rev-parse', 'main').trim();
    expect(mainCommitOf(cfg, gitIn(root), full.slice(0, 7))).toBe(full);
    expect(mainCommitOf(cfg, gitIn(root), 'nope')).toBeNull();
    git('checkout', '-q', '-b', 'side');
    git('commit', '-q', '--allow-empty', '-m', 'off main');
    const side = git('rev-parse', 'HEAD').trim();
    git('checkout', '-q', 'main');
    expect(mainCommitOf(cfg, gitIn(root), side)).toBeNull();
  });

});
