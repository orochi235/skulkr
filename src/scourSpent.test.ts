import { describe, expect, it } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { takeLease } from './lease.mjs';
import { ledgerDirOf, writeLedger } from './ledger.mjs';
import { fixQueueOf, setFixHold, writeFixQueue } from './scourFixQueue.mjs';
import { rulingsFileOf } from './scourRulings.mjs';
import { dropSpentFromFixQueue, queueRuledToFix } from './scourSpent.mjs';
import { project } from './scourTestKit.ts';

describe('dropSpentFromFixQueue', () => {
  it('drops a queued area whose every defect is ruled out, keeping one with work and one held for a hand fix', () => {
    const p = project();
    const commit = p.git('rev-parse', 'HEAD');
    const ledger = (area: string) => writeLedger(p.cfg, {
      area, commit, files: [`${area}/x.ts`],
      occasions: [{ n: 1, source: 'claude', kind: 'review' }],
      defects: [{ id: 'D1', sightings: [1], claim: 'c', where: `${area}/x.ts:1` }],
    });
    for (const a of ['spent', 'busy', 'held']) ledger(a);
    const file = join(p.root, rulingsFileOf(p.cfg));
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, ['spent', 'held'].map((area) => `${JSON.stringify({ area, commit, id: 'D1', ruling: 'dismiss', why: 'no', date: '2026-12-02' })}\n`).join(''));
    writeFixQueue(p.cfg, ['spent', 'busy', 'held']);
    setFixHold(p.cfg, 'held', 'D1');
    const said: string[] = [];
    expect(dropSpentFromFixQueue(p.cfg, p.root, (l: string) => said.push(l))).toEqual(['spent']);
    expect(fixQueueOf(p.cfg)).toEqual(['busy', 'held']);
    expect(said).toEqual(['fix queue: dropped spent, nothing left to fix']);
    expect(dropSpentFromFixQueue(p.cfg, p.root, () => {})).toEqual([]);
  });
});

describe('queueRuledToFix', () => {
  it('queues an area never delved to a stop whose defect is ruled fix, leaving one whose fix ruling was overruled', () => {
    const p = project();
    const commit = p.git('rev-parse', 'HEAD');
    for (const area of ['fresh', 'overruled', 'queued', 'held']) writeLedger(p.cfg, {
      area, commit, files: [`${area}/x.ts`], occasions: [],
      defects: [{ id: 'D1', sightings: [], claim: 'c', where: `${area}/x.ts:1` }],
    });
    const file = join(p.root, rulingsFileOf(p.cfg));
    mkdirSync(dirname(file), { recursive: true });
    const rule = (area: string, ruling: string) => `${JSON.stringify({ area, commit, id: 'D1', ruling, why: 'w', date: '2026-12-02' })}\n`;
    writeFileSync(file, rule('fresh', 'fix') + rule('overruled', 'fix') + rule('overruled', 'dismiss') + rule('queued', 'fix') + rule('held', 'fix'));
    writeFixQueue(p.cfg, ['queued']);
    // A live fix or guided run holds `held`: it took the area off the queue as it opened, and has its defects.
    const release = takeLease(join(ledgerDirOf(p.cfg, 'held'), 'lock'), { saturate: 'held', does: 'fix', max: 1, jobs: 'fix-3' })!;
    const said: string[] = [];
    expect(queueRuledToFix(p.cfg, p.root, (l: string) => said.push(l))).toEqual(['fresh']);
    expect(fixQueueOf(p.cfg)).toEqual(['queued', 'fresh']);
    expect(said).toEqual(['fix queue: queued fresh, its defect ruled fix still open']);
    expect(queueRuledToFix(p.cfg, p.root, () => {})).toEqual([]);
    release();
  });
});
