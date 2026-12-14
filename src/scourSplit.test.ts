import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pinnedCutsOf } from './scourCuts.mjs';
import { describe, expect, it } from 'vitest';
import { ledgerDirOf, ledgerOf, writeLedger } from './ledger.mjs';
import { chao2 } from './saturation.mjs';
import { fixQueueOf, writeFixQueue } from './scourFixQueue.mjs';
import { queueAfterSplit, splitLedgerOf, splitPendingIn, startScourLedger } from './scourSplit.mjs';
import { project } from './scourTestKit.ts';

const defect = (id: string, where: string, sightings: number[]) => ({ id, claim: `claim ${id}`, where, severity: 'medium', firstOccasion: sightings[0], sightings, sources: { claude: sightings } });
const parent = {
  area: 'src', commit: 'c0ffee0000', files: ['src/a.ts', 'src/b.ts'],
  occasions: [{ n: 1, source: 'claude', costUsd: 1 }, { n: 2, source: 'claude', costUsd: 1 }],
  defects: [defect('D1', 'src/a.ts:10', [1, 2]), defect('D2', 'src/b.ts:4 (fn)', [2]), defect('D3', 'b.ts', [1]), defect('D4', 'somewhere else', [1])],
};
const parts = [{ id: 'src_1', files: ['src/a.ts'] }, { id: 'src_2', files: ['src/b.ts'] }];

describe('splitLedgerOf', () => {
  it("gives each part the defects its files hold, closed ones too, numbered afresh, with the parent's sightings carried", () => {
    const shares = splitLedgerOf(parent, parts, (d: any) => d.id !== 'D3' && d.id !== 'D2');
    expect(shares.get('src_1')!.defects.map((d: any) => [d.id, d.carried.id])).toEqual([['D1', 'D1'], ['D2', 'D4']]);
    expect(shares.get('src_2')!.defects.map((d: any) => [d.id, d.carried.id])).toEqual([['D1', 'D2'], ['D2', 'D3']]);
    // Only a part with an open defect takes its parent's place in the fix queue.
    expect([shares.get('src_1')!.open, shares.get('src_2')!.open]).toEqual([2, 0]);
    const [d] = shares.get('src_2')!.defects;
    expect(d).toMatchObject({ claim: 'claim D2', sightings: [], sources: {}, carried: { area: 'src', commit: 'c0ffee0000', sightings: [2] } });
    expect(d).not.toHaveProperty('firstOccasion');
    expect(shares.get('src_1')!.carried).toEqual({ area: 'src', commit: 'c0ffee0000', occasions: parent.occasions, after: 0 });
  });
  it('resolves a bare file name to the part file it is the tail of', () => {
    expect(splitLedgerOf(parent, parts).get('src_2')!.defects.map((d: any) => d.carried.id)).toEqual(['D2', 'D3']);
  });
  it('sends a defect in a file that is gone to the part holding the file that took its code', () => {
    const was = { ...parent, files: [...parent.files, 'src/gone.ts'], defects: [defect('D1', 'src/gone.ts:3 (draw)', [1])] };
    const successors = { fileFor: (f: string, where: string) => (f === 'src/gone.ts' && where.includes('draw') ? 'src/b.ts' : undefined) };
    expect(splitLedgerOf(was, parts, () => true, successors).get('src_2')!.defects.map((d: any) => d.carried.id)).toEqual(['D1']);
    expect(splitLedgerOf(was, parts).get('src_1')!.defects.map((d: any) => d.carried.id)).toEqual(['D1']);
  });
  it("leaves a part's estimate to its own passes: carried defects count only once a pass of its own sees them", () => {
    const { defects } = splitLedgerOf(parent, parts).get('src_1')!;
    expect(chao2([], defects).S).toBe(0);
    const seen = defects.map((d: any, i: number) => (i === 0 ? { ...d, sightings: [1, 2] } : d));
    expect(chao2([{ n: 1 }, { n: 2 }], seen)).toMatchObject({ m: 2, S: 1 });
  });
});

describe('queueAfterSplit', () => {
  it("puts the parts carrying defects in the parent's place, once each", () => {
    expect(queueAfterSplit(['x', 'src', 'y'], 'src', ['src_1', 'src_2'])).toEqual(['x', 'src_1', 'src_2', 'y']);
    expect(queueAfterSplit(['src_2', 'src'], 'src', ['src_1', 'src_2'])).toEqual(['src_2', 'src_1']);
    expect(queueAfterSplit(['x'], 'src', ['src_1'])).toEqual(['x']);
  });
});

describe('startScourLedger', () => {
  const split = () => {
    const { root, cfg, git } = project();
    for (const f of ['a', 'b', 'c', 'd']) writeFileSync(join(root, `src/${f}.ts`), 'x\n'.repeat(450));
    git('add', '.');
    git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'more');
    return { root, git, cfg: { ...cfg, saturate: { ...cfg.saturate, subareas: { arms: [1000] } } } };
  };

  it('starts an empty ledger when the parent has none', async () => {
    const { root, cfg, git } = split();
    const commit = git('rev-parse', 'HEAD');
    expect(await startScourLedger(cfg, root, 'src_1', commit)).toMatchObject({ area: 'src_1', parent: 'src', occasions: [], defects: [] });
    expect(pinnedCutsOf(cfg)).toEqual({ src: [['src/a.ts', 'src/b.ts'], ['src/c.ts', 'src/d.ts', 'src/x.ts']] });
  });

  it("splits the parent's ledger among every part, hands its fix-queue place over, and sets it aside", async () => {
    const { root, cfg, git } = split();
    const commit = git('rev-parse', 'HEAD');
    writeLedger(cfg, { ...parent, commit, files: ['src/a.ts', 'src/b.ts', 'src/c.ts', 'src/d.ts', 'src/x.ts'], defects: [defect('D1', 'src/a.ts:1', [1]), defect('D2', 'src/d.ts:9', [1, 2])] });
    writeFixQueue(cfg, ['src']);
    const mine = await startScourLedger(cfg, root, 'src_1', commit);
    expect(mine).toMatchObject({ area: 'src_1', occasions: [], carried: { area: 'src' } });
    expect(mine.defects.map((d: any) => d.carried.id)).toEqual(['D1']);
    expect(ledgerOf(cfg, 'src_2')!.defects.map((d: any) => d.carried.id)).toEqual(['D2']);
    expect(fixQueueOf(cfg)).toEqual(['src_1', 'src_2']);
    expect(ledgerOf(cfg, 'src')).toBeUndefined();
    expect(existsSync(ledgerDirOf(cfg, `src.${commit.slice(0, 10)}`))).toBe(true);
  });

  it('splitPendingIn splits a delved parent with no part ledgers, leaves a split or held one, and refuses an uncut area', async () => {
    const { root, cfg, git } = split();
    const commit = git('rev-parse', 'HEAD');
    writeLedger(cfg, { ...parent, commit, files: ['src/a.ts', 'src/b.ts', 'src/c.ts', 'src/d.ts', 'src/x.ts'], defects: [defect('D1', 'src/c.ts:1', [1])] });
    await expect(splitPendingIn(cfg, root, ['nope'])).rejects.toThrow(/not cut into parts/);
    expect(await splitPendingIn(cfg, root)).toEqual({ split: [{ parent: 'src', parts: ['src_1', 'src_2'] }], skipped: [] });
    expect(ledgerOf(cfg, 'src_1')).toMatchObject({ area: 'src_1', defects: [], carried: { area: 'src' } });
    expect(ledgerOf(cfg, 'src_2')!.defects.map((d: any) => d.carried.id)).toEqual(['D1']);
    expect(ledgerOf(cfg, 'src')).toBeUndefined();
    expect(await splitPendingIn(cfg, root)).toEqual({ split: [], skipped: [] });
  });
});
