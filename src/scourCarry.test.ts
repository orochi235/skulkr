import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ledgerDirOf, ledgerOf, withLedgerHeld, writeLedger } from './ledger.mjs';
import { estimateOf, withInherited } from './saturation.mjs';
import { carryPendingIn, carryPlanOf } from './scourCarry.mjs';
import { fixQueueOf, openTestFor, writeFixQueue } from './scourFixQueue.mjs';
import { historyPathOf } from './scourHistory.mjs';
import { project } from './scourTestKit.ts';

const defect = (id: string, where: string, sightings: number[], more: object = {}) => ({ id, claim: `claim ${id}`, where, severity: 'medium', firstOccasion: sightings[0], sightings, sources: { claude: sightings }, ...more });
const passes = (k: number) => Array.from({ length: k }, (_, i) => ({ n: i + 1, source: 'claude', costUsd: 1 }));
const ledger = (area: string, files: string[], defects: object[], k = 2) => ({ area, commit: `${area.replace(/\W/g, '')}c0ffee00000`, files, occasions: passes(k), defects });
const allOpen = () => () => true;

describe('carryPlanOf', () => {
  it("retires a donor whose area is gone into an area with no ledger, which takes its defects, closed ones too, and passes", () => {
    const old = ledger('plot_2', ['g/a.ts', 'g/b.ts'], [defect('D1', 'g/a.ts:3', [1, 2]), defect('D2', 'g/b.ts:9', [2]), defect('D3', 'prose', [1]), defect('D4', 'g/a.ts:1', [1])], 6);
    const isOpenOf = () => (d: any) => d.id !== 'D4';
    const plan = carryPlanOf([['plot_2', old]], [{ id: 'plot.gantt', files: ['g/a.ts', 'g/b.ts'] }], [], isOpenOf);
    expect(plan.donors).toEqual([{ id: 'plot_2', retires: true, to: ['plot.gantt'], taking: ['plot.gantt'], movedTo: expect.any(Map) }]);
    const [r] = plan.receivers;
    expect(r).toMatchObject({ id: 'plot.gantt', fresh: true, carried: { area: 'plot_2', commit: old.commit, occasions: old.occasions } });
    // A retiring donor's defect naming no file goes to the area that took most of its files.
    expect(r.defects.map((d: any) => [d.id, d.carried.id, d.carried.sightings])).toEqual([['D1', 'D1', [1, 2]], ['D2', 'D2', [2]], ['D3', 'D3', [1]], ['D4', 'D4', [1]]]);
    expect(r.defects[0]).toMatchObject({ sightings: [], sources: {} });
    expect(r.defects[0]).not.toHaveProperty('firstOccasion');
    // The receiver's estimate reads the donor's passes, its carried defects sighted on them.
    expect(estimateOf({ ...r, occasions: [] }).m).toBe(6);
  });

  it("appends a partial drift to a receiver's own ledger, numbered after its highest, and marks the donor's moved", () => {
    const smil = ledger('svg.smil', ['s/a.ts', 's/b.ts'], [defect('D1', 's/b.ts:2', [1]), defect('D2', 's/a.ts:4', [1])]);
    const readers = ledger('svg.readers', ['s/r.ts'], [defect('D1', 's/r.ts:1', [1]), defect('D7', 's/r.ts:2', [2])]);
    const areas = [{ id: 'svg.smil', files: ['s/a.ts'] }, { id: 'svg.readers', files: ['s/b.ts', 's/r.ts'] }];
    const plan = carryPlanOf([['svg.smil', smil], ['svg.readers', readers]], areas, [], allOpen);
    expect(plan.donors).toMatchObject([{ id: 'svg.smil', retires: false, to: ['svg.readers'] }]);
    expect([...plan.donors[0]!.movedTo!]).toEqual([['D1', { area: 'svg.readers', id: 'D8' }]]);
    expect(plan.receivers).toEqual([{ id: 'svg.readers', fresh: false, defects: [expect.objectContaining({ id: 'D8', claim: 'claim D1', carried: expect.objectContaining({ area: 'svg.smil', id: 'D1' }) })] }]);
    // Marked moved, the donor's defect is closed there.
    const marked = { ...smil.defects[0], movedTo: { area: 'svg.readers', id: 'D8' } };
    expect(openTestFor({ ...smil, defects: [marked] }, [])(marked)).toBe(false);
    // Carried once, a second plan does nothing more.
    const after = carryPlanOf([['svg.smil', { ...smil, defects: [marked, smil.defects[1]] }], ['svg.readers', readers]], areas, [], allOpen);
    expect(after).toEqual({ donors: [], receivers: [] });
  });

  it("starts one ledger from two donors: the main donor's passes, the other's defects sighted on none", () => {
    const a = ledger('text_3', ['t/1.ts', 't/2.ts', 't/3.ts', 't/9.ts'], [defect('D1', 't/1.ts:1', [1, 2])], 3);
    const b = ledger('text.styles', ['t/4.ts', 't/5.ts'], [defect('D1', 't/4.ts:1', [1, 2])], 5);
    const areas = [{ id: 'text_3', files: ['t/9.ts'] }, { id: 'text.runs', files: ['t/1.ts', 't/2.ts', 't/3.ts', 't/4.ts', 't/5.ts'] }];
    const plan = carryPlanOf([['text_3', a], ['text.styles', b]], areas, [], allOpen);
    expect(plan.donors.map((d: any) => [d.id, d.retires])).toEqual([['text_3', false], ['text.styles', true]]);
    const [r] = plan.receivers;
    expect(r.carried?.area).toBe('text_3');
    expect(r.defects.map((d: any) => [d.id, d.carried.area])).toEqual([['D1', 'text_3'], ['D2', 'text.styles']]);
    const all = withInherited({ ...r, occasions: [] });
    expect(all.defects.map((d: any) => d.sightings)).toEqual([[-3, -2], []]);
  });

  it("leaves a parent cut into parts to split, and its parts' files with it while its ledger stands", () => {
    const parent = ledger('src', ['src/a.ts', 'src/b.ts'], [defect('D1', 'src/a.ts:1', [1])]);
    const near = ledger('lib', ['lib/x.ts', 'src/b.ts'], [defect('D1', 'src/b.ts:1', [1])]);
    const areas = [{ id: 'src_1', files: ['src/a.ts'], parent: 'src' }, { id: 'src_2', files: ['src/b.ts'], parent: 'src' }, { id: 'lib', files: ['lib/x.ts'] }];
    expect(carryPlanOf([['src', parent], ['lib', near]], areas, ['src'], allOpen)).toEqual({ donors: [], receivers: [] });
    // Once split (its ledger set aside), the part takes the drifted file.
    expect(carryPlanOf([['src.c0ffee0000', parent], ['lib', near]], areas, ['src'], allOpen).receivers.map((r: any) => r.id)).toEqual(['src_2']);
  });

  it('queues only the receivers taking an open defect, and keeps where a carried defect was carried from before', () => {
    const was = { ...defect('D1', 'g/a.ts:3', [1]), carried: { area: 'plot', commit: 'p0', id: 'D9', sightings: [1] } };
    const old = ledger('plot_2', ['g/a.ts', 'g/b.ts'], [was, defect('D2', 'g/b.ts:9', [2])]);
    const areas = [{ id: 'plot.gantt', files: ['g/a.ts'] }, { id: 'plot.bars', files: ['g/b.ts'] }];
    const plan = carryPlanOf([['plot_2', old]], areas, [], () => (d: any) => d.id === 'D2');
    expect(plan.donors[0]).toMatchObject({ to: ['plot.gantt', 'plot.bars'], taking: ['plot.bars'] });
    const gantt = plan.receivers.find((r: any) => r.id === 'plot.gantt')!;
    expect(gantt.defects[0].carried).toEqual({ area: 'plot_2', commit: old.commit, id: 'D1', sightings: [1], from: was.carried });
  });

  it("carries a defect whose file is off its ledger's list to the area holding that file now", () => {
    const smil = ledger('svg.smil', ['s/a.ts'], [defect('D1', 's/a.ts:2', [1]), defect('D2', 's/meta.ts:4', [1]), defect('D3', 's/gone.ts:1', [1])]);
    const areas = [{ id: 'svg.smil', files: ['s/a.ts'] }, { id: 'svg.paint', files: ['s/meta.ts'] }];
    const plan = carryPlanOf([['svg.smil', smil]], areas, [], allOpen);
    expect(plan.donors).toEqual([expect.objectContaining({ id: 'svg.smil', retires: false, to: ['svg.paint'], taking: ['svg.paint'] })]);
    expect(plan.receivers).toEqual([expect.objectContaining({ id: 'svg.paint', defects: [expect.objectContaining({ id: 'D1', where: 's/meta.ts:4' })] })]);
    // Carried once, it carries nothing more.
    const after = { ...smil, defects: smil.defects.map((d: any) => (d.id === 'D2' ? { ...d, movedTo: { area: 'svg.paint', id: 'D1' } } : d)) };
    expect(carryPlanOf([['svg.smil', after], ['svg.paint', ledger('svg.paint', ['s/meta.ts'], [])]], areas, [], allOpen).donors).toEqual([]);
  });

  it('leaves out a held donor, and one carrying into a held ledger', () => {
    const smil = ledger('svg.smil', ['s/a.ts', 's/b.ts'], [defect('D1', 's/b.ts:2', [1])]);
    const readers = ledger('svg.readers', ['s/r.ts'], []);
    const areas = [{ id: 'svg.smil', files: ['s/a.ts'] }, { id: 'svg.readers', files: ['s/b.ts', 's/r.ts'] }];
    const ledgers: [string, any][] = [['svg.smil', smil], ['svg.readers', readers]];
    expect(carryPlanOf(ledgers, areas, [], allOpen, { held: new Set(['svg.smil']) }).donors).toEqual([]);
    expect(carryPlanOf(ledgers, areas, [], allOpen, { held: new Set(['svg.readers']) }).donors).toEqual([]);
  });
});

describe('carryPendingIn', () => {
  const setUp = () => {
    const { root, cfg, git } = project(['a', 'b']);
    return { root, cfg, commit: git('rev-parse', 'HEAD') };
  };

  it("retires a gone area's ledger into the area holding its file, hands over its fix-queue place, and records it", async () => {
    const { root, cfg, commit } = setUp();
    writeLedger(cfg, { ...ledger('old', ['a/x.ts'], [defect('D1', 'a/x.ts:1', [1, 2])]), commit });
    writeFixQueue(cfg, ['old']);
    expect(await carryPendingIn(cfg, root)).toEqual({ carried: [{ from: 'old', to: ['a'], defects: 1, retired: true }], skipped: [] });
    expect(ledgerOf(cfg, 'a')).toMatchObject({ area: 'a', occasions: [], carried: { area: 'old' }, defects: [{ id: 'D1', carried: { area: 'old', id: 'D1', sightings: [1, 2] } }] });
    expect(ledgerOf(cfg, 'old')).toBeUndefined();
    expect(existsSync(ledgerDirOf(cfg, `old.${commit.slice(0, 10)}`))).toBe(true);
    expect(fixQueueOf(cfg)).toEqual(['a']);
    expect(JSON.parse(readFileSync(historyPathOf(cfg), 'utf8').trim())).toMatchObject({ kind: 'split', moved: true, ledger: 'old', area: 'old', parts: ['a'], defects: 1, usd: 0 });
    expect(await carryPendingIn(cfg, root)).toEqual({ carried: [], skipped: [] });
  });

  it("queues after a donor that keeps its area the receivers taking an open defect from it", async () => {
    const { root, cfg, commit } = setUp();
    writeLedger(cfg, { ...ledger('a', ['a/x.ts', 'b/x.ts'], [defect('D1', 'a/x.ts:1', [1]), defect('D2', 'b/x.ts:1', [1])]), commit });
    writeFixQueue(cfg, ['z', 'a', 'y']);
    await carryPendingIn(cfg, root);
    expect(fixQueueOf(cfg)).toEqual(['z', 'a', 'b', 'y']);
  });

  it('skips a donor another process holds', async () => {
    const { root, cfg, commit } = setUp();
    writeLedger(cfg, { ...ledger('old', ['a/x.ts'], [defect('D1', 'a/x.ts:1', [1])]), commit });
    const done = await withLedgerHeld(cfg, 'old', {}, () => carryPendingIn(cfg, root));
    expect(done).toEqual({ carried: [], skipped: [{ area: 'old', why: expect.stringMatching(/another skulkr scour is working on old/) }] });
    expect(ledgerOf(cfg, 'a')).toBeUndefined();
  });
});
