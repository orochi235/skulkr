import { describe, expect, it } from 'vitest';
import { ledgerDirOf, ledgerOf, reviewCommitOf, writeLedger } from './ledger.mjs';
import { blockingOf, mostSeenOf, spotDefectOf } from './saturation.mjs';
import { bumpsOf } from './scourBumps.mjs';
import { dropFromFixQueue, fixHoldsOf, fixQueueOf, setFixHold, writeFixQueue } from './scourFixQueue.mjs';
import { rulingsFileOf } from './scourRulings.mjs';
import { holdForHandFix, pauseForSpot, queueStoppedToFix, settleRuledSpots, settleSpotFix } from './scourSpot.mjs';
import { project } from './scourTestKit.ts';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/** A project whose `src` ledger has found D1 at all five of its passes and D2 at one. */
const pausedProject = () => {
  const p = project();
  const commit = p.git('rev-parse', 'HEAD');
  writeLedger(p.cfg, {
    area: 'src', commit, files: ['src/x.ts'],
    occasions: [1, 2, 3, 4, 5].map((n) => ({ n, source: 'claude', kind: 'review' })),
    defects: [{ id: 'D1', sightings: [1, 2, 3, 4, 5] }, { id: 'D2', sightings: [3] }],
  });
  return { ...p, commit };
};

/** `pausedProject` with D3 open too, so three defects are open: `saturate.spotWhole`, by default. */
const pausedWithThreeOpen = () => {
  const p = pausedProject();
  writeLedger(p.cfg, { ...ledgerOf(p.cfg, 'src'), defects: [...ledgerOf(p.cfg, 'src').defects, { id: 'D3', sightings: [4] }] });
  return p;
};

/** A fix of D1 on a branch, its tip answered; with `land`, fast-forwarded onto `main`. */
const fixBranch = (p: ReturnType<typeof pausedProject>, land: boolean) => {
  p.git('checkout', '-q', '-b', 'scour9-src-b1');
  writeFileSync(join(p.root, 'src', 'x.ts'), 'export const x = 2;\n');
  p.git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qam', 'fix D1');
  const tip = p.git('rev-parse', 'HEAD');
  p.git('checkout', '-q', 'main');
  if (land) p.git('merge', '-q', '--ff-only', tip);
  return tip;
};

const runOf = (verdict: string) => ({ run: 9, batches: [{ verdicts: [{ id: 'D1', verdict }] }] });

describe('spot fixes', () => {
  it('counts a spot-fixed defect\'s sightings only after its fix', () => {
    const ledger = { defects: [{ id: 'D1', sightings: [1, 2, 3, 4, 5, 7] }, { id: 'D2', sightings: [2, 6] }], spotFixes: [{ id: 'D1', after: 5 }] };
    expect(mostSeenOf(ledger)).toEqual({ id: 'D2', count: 2 });
    expect(mostSeenOf({ ...ledger, spotFixes: [] })).toEqual({ id: 'D1', count: 6 });
  });

  it('never counts a defect again once a spot settled it unfixed, however often it is sighted after', () => {
    const sightings = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
    for (const verdict of ['not a defect', 'duplicate', 'filed']) {
      const ledger = { defects: [{ id: 'D1', sightings }, { id: 'D2', sightings: [9] }], spotFixes: [{ id: 'D1', after: 5, verdict }] };
      expect(mostSeenOf(ledger)).toEqual({ id: 'D2', count: 1 });
    }
    const fixed = { defects: [{ id: 'D1', sightings }], spotFixes: [{ id: 'D1', after: 5, verdict: 'fixed' }] };
    expect(mostSeenOf(fixed)).toEqual({ id: 'D1', count: 6 });
  });

  it('lists every defect at stopSeen since its last spot fix as blocking, most-seen first, less those ruled out', () => {
    const ledger = { defects: [{ id: 'D1', sightings: [1, 2, 3, 4, 5, 7] }, { id: 'D2', sightings: [1, 2, 3, 4, 5, 6, 7] }, { id: 'D3', sightings: [1] }], spotFixes: [{ id: 'D1', after: 1 }] };
    expect(blockingOf(ledger, 5)).toEqual([{ id: 'D2', count: 7 }, { id: 'D1', count: 5 }]);
    expect(blockingOf(ledger, 5, new Set(['D2']))).toEqual([{ id: 'D1', count: 5 }]);
    expect(blockingOf(ledger, 0)).toEqual([]);
  });

  it('spot-fixes the most-seen defect at stopSeen sightings, unless a spot fix of it failed before', () => {
    const ledger = { defects: [{ id: 'D1', sightings: [1, 2, 3, 4, 5] }, { id: 'D2', sightings: [1] }] };
    expect(spotDefectOf(ledger, 5)).toBe('D1');
    expect(spotDefectOf(ledger, 6)).toBeNull();
    expect(spotDefectOf(ledger, 0)).toBeNull();
    expect(spotDefectOf({ ...ledger, spotTried: ['D1'] }, 5)).toBeNull();
  });

  it('once the fix lands, reviews main\'s new tip, keeps the ledger\'s commit, and bumps nothing', () => {
    const p = pausedProject();
    const tip = fixBranch(p, true);
    settleSpotFix(p.cfg, p.root, 'src', 'D1', { record: runOf('fixed'), tip }, () => {});
    const ledger = ledgerOf(p.cfg, 'src');
    expect(ledger.commit).toBe(p.commit);
    expect(reviewCommitOf(ledger)).toBe(tip);
    expect(ledger.spotFixes).toEqual([{ id: 'D1', run: 9, verdict: 'fixed', after: 5, from: p.commit, to: tip, changed: true }]);
    expect(mostSeenOf(ledger)).toEqual({ id: 'D2', count: 1 });
    expect(bumpsOf(p.cfg).delve).toEqual([]);
    expect(fixQueueOf(p.cfg)).toEqual([]);
  });

  it('settles a defect ruled not one without moving the ledger', () => {
    const p = pausedProject();
    settleSpotFix(p.cfg, p.root, 'src', 'D1', { record: runOf('not a defect'), tip: null }, () => {});
    const ledger = ledgerOf(p.cfg, 'src');
    expect(ledger.reviewAt).toBeUndefined();
    expect(ledger.spotFixes[0]).toMatchObject({ id: 'D1', verdict: 'not a defect', from: p.commit, to: p.commit });
    expect(bumpsOf(p.cfg).delve).toEqual([]);
  });

  it('queues the whole area to fix when the fix did not land, or no verdict came back', () => {
    for (const [verdict, land] of [['fixed', false], ['open', true]] as const) {
      const p = pausedProject();
      const tip = fixBranch(p, land);
      const lines: string[] = [];
      expect(settleSpotFix(p.cfg, p.root, 'src', 'D1', { record: runOf(verdict), tip }, (l: string) => lines.push(l))).toBeNull();
      expect(ledgerOf(p.cfg, 'src').spotFixes).toBeUndefined();
      expect(ledgerOf(p.cfg, 'src').spotTried).toEqual(['D1']);
      expect(spotDefectOf(ledgerOf(p.cfg, 'src'), 5)).toBeNull();
      expect(fixQueueOf(p.cfg)).toEqual(['src']);
      expect(bumpsOf(p.cfg).fix).toEqual(['src']);
      expect(lines.join('\n')).toMatch(/queued the whole area/);
    }
  });

  /** Writes `rulings` to the project's rulings file. */
  const writeRulings = (p: ReturnType<typeof pausedProject>, rulings: object[]) => {
    const file = join(p.root, rulingsFileOf(p.cfg));
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, rulings.map((r) => `${JSON.stringify(r)}\n`).join(''));
  };

  it('settles a spot defect ruled fixed by hand once its commit is in main, taking the area off the fix queue', () => {
    const p = pausedProject();
    const tip = fixBranch(p, true);
    writeFixQueue(p.cfg, ['src']);
    setFixHold(p.cfg, 'src', 'D1');
    writeRulings(p, [{ area: 'src', commit: p.commit, id: 'D1', ruling: 'fixed', why: 'by hand', in: `weasel ${tip.slice(0, 10)}` }]);
    expect(settleRuledSpots(p.cfg, p.root, () => {})).toEqual(['src']);
    const ledger = ledgerOf(p.cfg, 'src');
    expect(ledger.spotFixes).toEqual([{ id: 'D1', run: null, verdict: 'fixed', after: 5, from: p.commit, to: tip, changed: true }]);
    expect(reviewCommitOf(ledger)).toBe(tip);
    expect(bumpsOf(p.cfg).delve).toEqual([]);
    expect(fixQueueOf(p.cfg)).toEqual([]);
    // Settled once: a second check finds nothing past the gate.
    expect(settleRuledSpots(p.cfg, p.root, () => {})).toEqual([]);
  });

  it('leaves a set-aside ledger alone, rather than writing it over its area\'s again and again', () => {
    const p = pausedProject();
    const tip = fixBranch(p, true);
    const aside = `src.${p.commit.slice(0, 10)}`;
    const dir = ledgerDirOf(p.cfg, aside);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'ledger.json'), JSON.stringify(ledgerOf(p.cfg, 'src')));
    writeFixQueue(p.cfg, [aside]);
    writeRulings(p, [{ area: 'src', commit: p.commit, id: 'D1', ruling: 'fixed', why: 'by hand', in: tip }]);
    expect(settleRuledSpots(p.cfg, p.root, () => {}, null, [aside])).toEqual([]);
    expect(ledgerOf(p.cfg, 'src').spotFixes).toBeUndefined();
  });

  it('settles only the areas named, given some', () => {
    const p = pausedProject();
    const tip = fixBranch(p, true);
    writeFixQueue(p.cfg, ['src']);
    setFixHold(p.cfg, 'src', 'D1');
    writeRulings(p, [{ area: 'src', commit: p.commit, id: 'D1', ruling: 'fixed', why: 'by hand', in: tip }]);
    expect(settleRuledSpots(p.cfg, p.root, () => {}, null, ['other'])).toEqual([]);
    expect(fixQueueOf(p.cfg)).toEqual(['src']);
    expect(settleRuledSpots(p.cfg, p.root, () => {}, null, ['src'])).toEqual(['src']);
  });

  it('settles a spot defect ruled fixed in an area queued to fix whole, leaving it queued and its delve unbumped', () => {
    const p = pausedProject();
    const tip = fixBranch(p, true);
    writeFixQueue(p.cfg, ['src']);
    writeRulings(p, [{ area: 'src', commit: p.commit, id: 'D1', ruling: 'fixed', why: 'by hand', in: tip }]);
    expect(settleRuledSpots(p.cfg, p.root, () => {})).toEqual(['src']);
    expect(ledgerOf(p.cfg, 'src').spotFixes).toEqual([expect.objectContaining({ id: 'D1', verdict: 'fixed' })]);
    expect(fixQueueOf(p.cfg)).toEqual(['src']);
    expect(bumpsOf(p.cfg).delve).toEqual([]);
  });

  it('holds an area its delve paused for a spot fix by hand, and leaves one already queued whole as it was', () => {
    const p = pausedProject();
    holdForHandFix(p.cfg, 'src', 'D1', () => {});
    expect(fixHoldsOf(p.cfg)).toEqual({ src: 'D1' });
    dropFromFixQueue(p.cfg, ['src']);
    expect(fixHoldsOf(p.cfg)).toEqual({});
    writeFixQueue(p.cfg, ['src']);
    holdForHandFix(p.cfg, 'src', 'D1', () => {});
    expect(fixHoldsOf(p.cfg)).toEqual({});
  });

  it('settles a spot defect ruled dismissed or filed, and leaves one ruled fixed outside main paused', () => {
    for (const ruling of ['dismiss', 'filed']) {
      const p = pausedProject();
      writeRulings(p, [{ area: 'src', commit: p.commit, id: 'D1', ruling, why: 'w', in: 'docs/TODO.md' }]);
      expect(settleRuledSpots(p.cfg, p.root, () => {})).toEqual(['src']);
      expect(ledgerOf(p.cfg, 'src').reviewAt).toBeUndefined();
    }
    const p = pausedProject();
    const tip = fixBranch(p, false);
    writeRulings(p, [{ area: 'src', commit: p.commit, id: 'D1', ruling: 'fixed', why: 'w', in: tip }]);
    const lines: string[] = [];
    expect(settleRuledSpots(p.cfg, p.root, (l: string) => lines.push(l))).toEqual([]);
    expect(ledgerOf(p.cfg, 'src').spotFixes).toBeUndefined();
    expect(fixQueueOf(p.cfg)).toEqual([]);
    expect(lines.join('\n')).toMatch(/not yet in main/);
  });

  it('settles a spot defect a landed fix run already fixed, so a delve stops re-finding it on its frozen commit', () => {
    const p = pausedProject();
    const run = (landedAt: string | null) => {
      const dir = join(p.cfg.state, 'scour', 'fix-9');
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'record.json'), JSON.stringify({ run: 9, area: 'src', commit: p.commit, batches: [{ n: 1, branch: 'scour9-src-b1', verify: { ok: true }, verdicts: [{ id: 'D1', verdict: 'fixed', line: '[D1] x: fixed abc' }] }], ...(landedAt ? { landedAt, landing: 'main fast-forwarded to abc1234' } : {}) }));
    };
    run(null);
    expect(settleRuledSpots(p.cfg, p.root, () => {})).toEqual([]);
    run(new Date().toISOString());
    expect(settleRuledSpots(p.cfg, p.root, () => {})).toEqual(['src']);
    expect(ledgerOf(p.cfg, 'src').spotFixes).toEqual([expect.objectContaining({ id: 'D1', run: null, verdict: 'fixed', after: 5 })]);
  });

  it('settles a spot defect a landed fix run fixed though a ruling directed its fix', () => {
    const p = pausedProject();
    writeRulings(p, [{ area: 'src', commit: p.commit, id: 'D1', ruling: 'fix', why: 'do it this way', date: '2026-01-01T00:00:00.000Z' }]);
    const dir = join(p.cfg.state, 'scour', 'fix-9');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'record.json'), JSON.stringify({ run: 9, area: 'src', commit: p.commit, batches: [{ n: 1, branch: 'scour9-src-b1', verify: { ok: true }, verdicts: [{ id: 'D1', verdict: 'fixed', line: '[D1] x: fixed abc' }] }], landedAt: new Date().toISOString(), landing: 'main fast-forwarded to abc1234' }));
    expect(settleRuledSpots(p.cfg, p.root, () => {})).toEqual(['src']);
  });

  it('settles a spot defect a fix run dismissed though its verify failed, as the Scour page reads it closed', () => {
    const p = pausedProject();
    const dir = join(p.cfg.state, 'scour', 'fix-9');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'record.json'), JSON.stringify({ run: 9, area: 'src', commit: p.commit, batches: [{ n: 1, branch: 'scour9-src-b1', verify: { ok: false }, verdicts: [{ id: 'D1', verdict: 'not a defect', line: '[D1] x: not a defect — fine' }] }] }));
    expect(settleRuledSpots(p.cfg, p.root, () => {})).toEqual(['src']);
    expect(ledgerOf(p.cfg, 'src').spotFixes).toEqual([expect.objectContaining({ id: 'D1', verdict: 'not a defect' })]);
  });

  it('settles a spot defect the registry closes unfixed (moved, declined), as the Scour page reads it closed', () => {
    for (const status of ['moved', 'declined']) {
      const p = pausedProject();
      const registered = () => new Map([['D1', { id: 'd-1', status }]]);
      expect(settleRuledSpots(p.cfg, p.root, () => {}, registered, ['src'])).toEqual(['src']);
      expect(ledgerOf(p.cfg, 'src').spotFixes).toEqual([expect.objectContaining({ id: 'D1', verdict: status })]);
    }
  });

  it('settles a spot defect fixed by a run whose landing was backfilled as merged by hand', () => {
    const p = pausedProject();
    const dir = join(p.cfg.state, 'scour', 'fix-9');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'record.json'), JSON.stringify({ run: 9, area: 'src', commit: p.commit, batches: [{ n: 1, branch: 'scour9-src-b1', verify: { ok: true }, verdicts: [{ id: 'D1', verdict: 'fixed', line: '[D1] x: fixed abc' }] }], landing: 'main merged e7e2699dc1 by hand (backfilled)' }));
    writeFixQueue(p.cfg, ['src']);
    setFixHold(p.cfg, 'src', 'D1');
    expect(settleRuledSpots(p.cfg, p.root, () => {})).toEqual(['src']);
    expect(fixQueueOf(p.cfg)).toEqual([]);
  });

  it('settles a queued spot defect the registry records fixed, at main, though its fixer commit is gone', () => {
    const p = pausedProject();
    const tip = fixBranch(p, true);
    writeFixQueue(p.cfg, ['src']);
    setFixHold(p.cfg, 'src', 'D1');
    const registered = () => new Map([['D1', { id: 'd-1', status: 'fixed', sha: '8108cae06d' }]]);
    expect(settleRuledSpots(p.cfg, p.root, () => {}, registered)).toEqual(['src']);
    expect(ledgerOf(p.cfg, 'src').spotFixes).toEqual([expect.objectContaining({ id: 'D1', verdict: 'fixed', to: tip })]);
    expect(fixQueueOf(p.cfg)).toEqual([]);
  });

  it('queues an area with spotWhole open defects to fix whole when its delve pauses, holding one with fewer', () => {
    const hand = (p: ReturnType<typeof pausedProject>) => ({ ...p.cfg, saturate: { ...p.cfg.saturate, spotFix: 'hand' } });
    const lines: string[] = [];
    const three = pausedWithThreeOpen();
    pauseForSpot(hand(three), three.root, 'src', 'D1', (l: string) => lines.push(l));
    expect(fixQueueOf(three.cfg)).toEqual(['src']);
    expect(fixHoldsOf(three.cfg)).toEqual({});
    expect(bumpsOf(three.cfg).fix).toEqual(['src']);
    expect(lines.join('\n')).toMatch(/3 defects open/);
    const two = pausedProject();
    pauseForSpot(hand(two), two.root, 'src', 'D1', () => {});
    expect(fixHoldsOf(two.cfg)).toEqual({ src: 'D1' });
    const off = pausedWithThreeOpen();
    pauseForSpot({ ...hand(off), saturate: { ...hand(off).saturate, spotWhole: 0 } }, off.root, 'src', 'D1', () => {});
    expect(fixHoldsOf(off.cfg)).toEqual({ src: 'D1' });
  });

  it('queues an area its delve stopped with defects open at the fix queue\'s end, keeping a queued one\'s place', () => {
    const p = pausedProject();
    writeFixQueue(p.cfg, ['other']);
    const lines: string[] = [];
    expect(queueStoppedToFix(p.cfg, p.root, 'src', (l: string) => lines.push(l))).toBe(true);
    expect(fixQueueOf(p.cfg)).toEqual(['other', 'src']);
    expect(bumpsOf(p.cfg).fix).toEqual([]);
    expect(lines.join('\n')).toMatch(/stopped with 2 open/);
    writeFixQueue(p.cfg, ['src', 'other']);
    expect(queueStoppedToFix(p.cfg, p.root, 'src', () => {})).toBe(false);
    expect(fixQueueOf(p.cfg)).toEqual(['src', 'other']);
  });

  it('keeps an area held for a spot fix on the queue, its hold let go, when the defect settles with spotWhole others open', () => {
    const p = pausedWithThreeOpen();
    writeLedger(p.cfg, { ...ledgerOf(p.cfg, 'src'), defects: [...ledgerOf(p.cfg, 'src').defects, { id: 'D4', sightings: [2] }] });
    writeFixQueue(p.cfg, ['src']);
    setFixHold(p.cfg, 'src', 'D1');
    writeRulings(p, [{ area: 'src', commit: p.commit, id: 'D1', ruling: 'dismiss', why: 'w', in: 'docs/TODO.md' }]);
    expect(settleRuledSpots(p.cfg, p.root, () => {})).toEqual(['src']);
    expect(fixQueueOf(p.cfg)).toEqual(['src']);
    expect(fixHoldsOf(p.cfg)).toEqual({});
  });
});
