import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ledgerDirOf, ledgerOf, withLedgerHeld, writeLedger } from './ledger.mjs';
import { carriedDefectOf } from './scourCarried.mjs';
import { carryLeftBehindIn, leftBehindPlanOf, setAsideDonorsIn } from './scourCarryClosed.mjs';
import { appendHistory } from './scourHistory.mjs';
import { project } from './scourTestKit.ts';

const defect = (id: string, where: string) => ({ id, claim: `claim ${id}`, where, severity: 'medium', firstOccasion: 1, sightings: [1], sources: { claude: [1] } });
const ENDED = '2026-12-07T05:09:21.930Z';

describe('setAsideDonorsIn', () => {
  const aside = (id: string, area: string, commit: string) => [id, { area, commit, files: [], defects: [] }] as [string, any];

  it("takes each split line's set-aside ledger, the -<ms> one it ended beside on a clash, never a fresh delve's", () => {
    const ledgers = [aside('devtools.15dd256157', 'devtools', '15dd256157ff'), aside('devtools.15dd256157-1796620161931', 'devtools', '15dd256157ff'), aside('core.99595a446e', 'core', '99595a446eff'), aside('scale.568f19b0a5', 'scale', '568f19b0a5ff')];
    const lines = [{ kind: 'split', ledger: 'devtools', commit: '15dd256157ff', ended: ENDED }, { kind: 'split', ledger: 'core', commit: '99595a446eff', ended: ENDED }, { kind: 'delve', ledger: 'scale' }];
    expect(setAsideDonorsIn(lines, ledgers)).toEqual(['core.99595a446e', 'devtools.15dd256157-1796620161931']);
  });

  it('takes a set-aside ledger another names as its donor where history has lost its line', () => {
    const part = ['plot.gantt', { area: 'plot.gantt', commit: 'x', files: [], defects: [], carried: { area: 'plot_2', commit: '24267f500eff', occasions: [] } }] as [string, any];
    expect(setAsideDonorsIn([], [aside('plot_2.24267f500e', 'plot_2', '24267f500eff'), part])).toEqual(['plot_2.24267f500e']);
  });
});

describe('leftBehindPlanOf', () => {
  it("moves each defect no ledger carried to the live ledger holding its file, numbered after the receiver's highest", () => {
    const old = { area: 'old', commit: 'c0ffee000000', files: ['a/x.ts', 'b/x.ts'], occasions: [], defects: [defect('D1', 'a/x.ts:1'), defect('D2', 'b/x.ts:2'), defect('D3', 'prose')] };
    const a = { area: 'a', commit: 'f00', files: ['a/x.ts'], occasions: [], defects: [carriedDefectOf(old.defects[0], old, 'D4')] };
    const b = { area: 'b', commit: 'f00', files: ['b/x.ts'], occasions: [], defects: [] };
    const areas = [{ id: 'a', files: ['a/x.ts'] }, { id: 'b', files: ['b/x.ts'] }];
    const plan = leftBehindPlanOf([['old.c0ffee0000', old], ['a', a], ['b', b]], areas, [], ['old.c0ffee0000']);
    // D3 names no file, so it goes to the area holding most of the donor's files, the first by id on a tie.
    expect(plan.receivers.map((r: any) => [r.id, r.defects.map((d: any) => [d.id, d.carried.id])])).toEqual([['a', [['D5', 'D3']]], ['b', [['D1', 'D2']]]]);
    expect(plan.unplaced).toEqual([]);
    const gone = leftBehindPlanOf([['old.c0ffee0000', old], ['a', a]], areas, [], ['old.c0ffee0000']);
    expect(gone.unplaced).toEqual([{ from: 'old.c0ffee0000', id: 'D2', to: 'b' }]);
  });
});

describe('carryLeftBehindIn', () => {
  it('writes them into the receivers once, and skips a receiver another process holds', async () => {
    const { root, cfg, git } = project(['a', 'b']);
    const commit = git('rev-parse', 'HEAD');
    const old = { area: 'old', commit: 'c0ffee0000aa', files: ['a/x.ts', 'b/x.ts'], occasions: [{ n: 1, source: 'claude' }], defects: [defect('D1', 'a/x.ts:1'), defect('D2', 'b/x.ts:2')] };
    mkdirSync(ledgerDirOf(cfg, 'old.c0ffee0000'), { recursive: true });
    writeFileSync(join(ledgerDirOf(cfg, 'old.c0ffee0000'), 'ledger.json'), JSON.stringify(old));
    appendHistory(cfg, { kind: 'split', moved: true, ledger: 'old', area: 'old', commit: old.commit, parts: ['a', 'b'], defects: 0, started: ENDED, ended: ENDED, usd: 0 });
    writeLedger(cfg, { area: 'a', commit, files: ['a/x.ts'], occasions: [], defects: [] });
    writeLedger(cfg, { area: 'b', commit, files: ['b/x.ts'], occasions: [], defects: [] });
    const first = await withLedgerHeld(cfg, 'b', {}, () => carryLeftBehindIn(cfg, root));
    expect(first).toEqual({ moved: [{ to: 'a', from: ['old.c0ffee0000'], defects: 1 }], skipped: [{ area: 'b', why: expect.stringMatching(/another skulkr scour/) }], unplaced: [] });
    expect(await carryLeftBehindIn(cfg, root)).toEqual({ moved: [{ to: 'b', from: ['old.c0ffee0000'], defects: 1 }], skipped: [], unplaced: [] });
    expect(ledgerOf(cfg, 'b').defects).toEqual([expect.objectContaining({ id: 'D1', carried: expect.objectContaining({ area: 'old', id: 'D2' }) })]);
    expect(await carryLeftBehindIn(cfg, root)).toEqual({ moved: [], skipped: [], unplaced: [] });
  });
});
