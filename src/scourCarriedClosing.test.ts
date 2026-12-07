import { describe, expect, it } from 'vitest';
import { defectGraphOf } from './defectGraph.mjs';
import { entryOf } from './registry.mjs';
import { withFixWord } from './registryFixes.mjs';
import { registryLinesOf } from './saturationList.mjs';
import { estimateOf } from './saturation.mjs';
import { carriedDefectOf } from './scourCarried.mjs';
import { fixShelfOf, fixStatusesFor, openTestFor, registryFixedIn } from './scourFixStatus.mjs';
import { rulingsOn } from './scourRulings.mjs';

const found = (id: string, sightings: number[]) => ({ id, claim: `claim ${id}`, where: `src/f.ts:${id.slice(1)}`, severity: 'medium', sightings, sources: { claude: sightings } });
const donor = { area: 'rapier', commit: '8ded0fb572aaaa', files: ['src/f.ts'], occasions: [1, 2, 3].map((n) => ({ n, source: 'claude' })), defects: [found('D1', [1, 2]), found('D2', [3]), found('D3', [1])] };
/** `donor` split into one part: its defects carried, its passes inherited. */
const part = { area: 'rapier.physics', commit: 'feed000000bbbb', files: ['src/f.ts'], occasions: [], carried: { area: donor.area, commit: donor.commit, occasions: donor.occasions }, defects: donor.defects.map((d, i) => carriedDefectOf(d, donor, `D${i + 1}`)) };
const run = (n: number, verdicts: object[]) => ({ n, dir: '/nowhere', jobs: [], record: { run: n, area: donor.area, ledgerCommit: donor.commit, started: '2026-12-06', batches: [{ n: 1, verify: { ok: true }, commits: 1, branch: `scour${n}-rapier-b1`, verdicts }] } });
const runs = [run(15, [{ id: 'D1', verdict: 'fixed', line: '[D1] (scour): fixed abc1234', sha: 'abc1234' }])];
const filed = [{ area: donor.area, commit: donor.commit, id: 'D2', ruling: 'filed', why: 'tracked', in: 'TODO', date: '2026-12-06' }];

describe('a carried defect closed where it was found', () => {
  it('reads as fixed by the run that fixed it there, filed under its ruling, and open otherwise', () => {
    const statuses = fixStatusesFor(part, runs);
    expect(statuses.D1).toEqual({ status: 'fixed', run: 15, branch: 'scour15-rapier-b1', verified: true, carried: { area: 'rapier', id: 'D1' } });
    expect(rulingsOn(part, filed).D2).toMatchObject({ id: 'D2', ruling: 'filed' });
    expect(part.defects.map(openTestFor(part, runs, new Set(), filed))).toEqual([false, false, true]);
    const shelf = fixShelfOf({ saturate: { recurrent: 2 } }, part, runs, {}, new Set(), null, rulingsOn(part, filed));
    expect(shelf?.batches.flatMap((b: any) => b.defects.map((d: any) => d.id))).toEqual(['D3']);
    expect(shelf?.statuses.D2).toMatchObject({ status: 'filed' });
  });

  it('reads its closing down a chain of carries, and its own run before its donor\'s', () => {
    const later = { ...part, area: 'rapier.frames', commit: 'beef000000cccc', defects: part.defects.map((d) => carriedDefectOf(d, part, d.id)) };
    expect(fixStatusesFor(later, runs).D1).toMatchObject({ status: 'fixed', run: 15 });
    expect(rulingsOn(later, filed).D2).toMatchObject({ ruling: 'filed' });
    const own = { n: 16, dir: '/nowhere', jobs: [], record: { run: 16, area: later.area, ledgerCommit: later.commit, batches: [{ n: 1, commits: 0, verdicts: [{ id: 'D1', verdict: 'question', line: '[D1] (scour): question' }] }] } };
    expect(fixStatusesFor(later, [...runs, own]).D1).toMatchObject({ status: 'question', run: 16 });
  });

  it("takes the registry line of the defect it was where it has none of its own", () => {
    const lines = new Map([['rapier@8ded0fb572', new Map([['D3', { id: 'd-1', status: 'fixed' }]])]]);
    const registered = (key: string) => lines.get(key) ?? new Map();
    expect(registryFixedIn(registryLinesOf(part, registered))).toEqual(new Set(['D3']));
  });

  it('counts in its receiver\'s estimate, sighted where its donor saw it, as an open one does', () => {
    const open = { ...part, defects: part.defects.filter((d) => d.id === 'D3') };
    expect(estimateOf(part).S).toBe(3);
    expect(estimateOf(open).S).toBe(1);
    expect(estimateOf(part).m).toBe(3);
  });
});

describe('the registry over a carried defect', () => {
  const landed = (l: any, before = Infinity) => ({ key: `${l.area}@${l.commit.slice(0, 10)}`, area: l.area, commit: l.commit, before, defects: l.defects });

  it('joins it to the defect it was in a landed ledger, read in either order, and closes it by that defect\'s word', () => {
    for (const order of [[donor, part], [part, donor]]) {
      const graph = defectGraphOf([], { ledgers: order.map((l) => landed(l)) });
      expect(graph).toHaveLength(3);
      const d1 = entryOf(graph.find((o: any) => o.claim === 'claim D1'));
      expect(d1.sightings.map((s: any) => s.ledger)).toEqual(['rapier@8ded0fb572', 'rapier.physics@feed000000']);
      expect(d1.sightings[1].carried).toEqual(['rapier@8ded0fb572/D1']);
      const words = new Map([['rapier@8ded0fb572/D1', { at: '2026-12-06', fix: 15, area: 'rapier', verdict: 'fixed', sha: 'abc1234' }]]);
      expect(withFixWord(d1, words)).toMatchObject({ status: 'fixed', resolved: { fix: 15, verdict: 'fixed' } });
    }
  });

  it('stands alone where its donor never landed, and still closes by its donor\'s word', () => {
    const [d1] = defectGraphOf([], { ledgers: [landed(part)] }).map(entryOf);
    const words = new Map([['rapier@8ded0fb572/D1', { at: '2026-12-06', fix: 15, area: 'rapier', verdict: 'fixed', sha: 'abc1234' }]]);
    expect(withFixWord(d1, words).status).toBe('fixed');
  });
});

