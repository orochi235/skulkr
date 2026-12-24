import { rmSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { writeLedger } from './ledger.mjs';
import { cutOf, writeCut } from './scourCut.mjs';
import { drainFixQueue, writeFixQueue } from './scourFixQueue.mjs';
import { scourTriageCommand, heldForTriageIn, startTriageWhenDue, triageAboveOf, triageHoldOf, triageQueueIn, triageQueueLines } from './scourTriageQueue.mjs';
import { noteTriageFailed, settleTriage, TRIAGE_TRIES } from './scourTriageWork.mjs';
import { project } from './scourTestKit.ts';
import { setTier } from './tiers.mjs';

beforeAll(() => {
  Object.assign(process.env, { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' });
});

const setUp = () => {
  const { cfg, git, root } = project(['a', 'b', 'c', 'd']);
  const commit = git('rev-parse', 'main');
  const ledgerOf = (area: string, n: number) => ({ area, commit, files: [`${area}/x.ts`], occasions: [{}], defects: Array.from({ length: n }, (_, k) => ({ id: `D${k + 1}`, claim: `${area} claim ${k + 1}`, where: `${area}/x.ts:1`, sightings: [1] })) });
  const ledgers = Object.fromEntries([['a', 1], ['b', 2], ['c', 1], ['d', 1]].map(([area, n]) => [area, ledgerOf(area as string, n as number)]));
  for (const l of Object.values(ledgers)) writeLedger(cfg, l);
  return { cfg, root, ledgers };
};

describe('the triage queue', () => {
  it('holds every area with something to triage, the fix queue first in its order, then by priority', () => {
    const { cfg, root, ledgers } = setUp();
    writeFixQueue(cfg, ['b', 'a']);
    setTier(cfg, 'd', '1');
    setTier(cfg, 'c', 'off');
    expect(triageQueueIn(cfg, root).map((r) => r.area)).toEqual(['b', 'a', 'd']);
    expect(triageQueueIn(cfg, root)[0]).toMatchObject({ area: 'b', awaiting: 0, unread: 2, held: null });
    settleTriage(cfg, ledgers.a, { attempted: ['D1'] });
    expect(triageQueueIn(cfg, root).map((r) => r.area)).toEqual(['b', 'd']);
  });

  it('puts the areas above its cut first, and draws the cut', () => {
    const { cfg, root } = setUp();
    writeCut(cfg, 'triage', ['d']);
    const rows = triageQueueIn(cfg, root);
    expect(rows[0]).toMatchObject({ area: 'd', run: true });
    expect(triageQueueLines(rows).some((l) => l.startsWith('── cut'))).toBe(true);
  });

  it('takes off the cut what no longer waits', () => {
    const { cfg, root, ledgers } = setUp();
    writeCut(cfg, 'triage', ['a', 'b', 'gone']);
    settleTriage(cfg, ledgers.a, { attempted: ['D1'] });
    expect(triageAboveOf(cfg, root)).toEqual(['b']);
    expect(cutOf(cfg, 'triage')).toEqual(['b']);
  });

  it('lists what triage asks a person after the queue', async () => {
    const { cfg, root, ledgers } = setUp();
    settleTriage(cfg, ledgers.a, { ask: [{ ids: ['D1'], why: 'changes the API' }] });
    const lines: string[] = [];
    await scourTriageCommand(cfg, root, ['ls'], {}, (l: string) => lines.push(l));
    expect(lines.slice(-2)).toEqual(['triage asks a person:', '  a D1: changes the API']);
  });

  it('refuses to cut an area with nothing to triage', async () => {
    const { cfg, root } = setUp();
    await expect(scourTriageCommand(cfg, root, ['run', 'nowhere'], {}, () => {})).rejects.toThrow(/nowhere has nothing to triage/);
  });
});

describe('triage by default', () => {
  // `c` holds a design-sized defect, which awaits a ruling; the rest only unread ones.
  const withAwaiting = () => {
    const set = setUp();
    const c = { ...set.ledgers.c, defects: [{ ...set.ledgers.c.defects[0], size: 'design' }] };
    writeLedger(set.cfg, c);
    return { ...set, c };
  };

  it('puts every area with a defect awaiting a ruling above the cut, after the cut\'s own', () => {
    const { cfg, root } = withAwaiting();
    expect(triageAboveOf(cfg, root)).toEqual(['c']);
    writeCut(cfg, 'triage', ['d']);
    expect(triageAboveOf(cfg, root)).toEqual(['d', 'c']);
    expect(triageQueueIn(cfg, root).filter((r) => r.run).map((r) => r.area)).toEqual(['d', 'c']);
    // Only unread defects wait for a cut: reading for shared causes costs a job an area.
    expect(triageAboveOf(cfg, root)).not.toContain('a');
  });

  it('takes an area above the fix cut to read its defects, holding it from its fixer until read or given up on', () => {
    const { cfg, root, ledgers } = setUp();
    writeFixQueue(cfg, ['a', 'b']);
    expect(triageAboveOf(cfg, root)).toEqual([]);
    writeCut(cfg, 'fix', ['a', 'b']);
    expect(triageAboveOf(cfg, root)).toEqual(['a', 'b']);
    expect([...heldForTriageIn(cfg, root, ['a', 'b'])]).toEqual(['a', 'b']);
    settleTriage(cfg, ledgers.a!, { attempted: ['D1'] });
    for (let i = 0; i < TRIAGE_TRIES; i++) noteTriageFailed(cfg, ledgers.b!, ['D1', 'D2']);
    expect(heldForTriageIn(cfg, root, ['a', 'b']).size).toBe(0);
    expect(triageAboveOf(cfg, root)).toEqual([]);
    const off = { ...cfg, saturate: { ...cfg.saturate, triageAuto: false } };
    expect(heldForTriageIn(off, root, ['c']).size).toBe(0);
    expect(heldForTriageIn(cfg, root, ['c']).size).toBe(1);
  });

  it('has the fix drain pass over an area triage has yet to read, and say so', async () => {
    const { cfg, root } = setUp();
    writeFixQueue(cfg, ['a', 'b']);
    writeCut(cfg, 'fix', ['a', 'b']);
    const said: string[] = [];
    const polls = { n: 0 };
    // Both wait at first; then `b` is read and starts, dying at once as a config that is not there makes it.
    const untriaged = () => new Set(polls.n++ === 0 ? ['a', 'b'] : ['a']);
    await expect(drainFixQueue({ ...cfg, file: '/nonexistent/config.mjs' }, { liveFixes: () => [], landing: () => false, holds: () => true, pool: () => [], untriaged, root, say: (l: string) => said.push(l), pollMs: 1 }))
      .rejects.toThrow(/fix job of b died before it started/);
    expect(said[0]).toBe('fix queue: held, a waits for triage to read it');
    expect(said.some((l) => l.includes('started a'))).toBe(false);
  });

  it('takes none by itself with saturate.triageAuto off', () => {
    const { cfg, root } = withAwaiting();
    const off = { ...cfg, saturate: { ...cfg.saturate, triageAuto: false } };
    expect(triageAboveOf(off, root)).toEqual([]);
    expect(triageQueueIn(off, root).some((r) => r.run)).toBe(false);
  });

  it('stops taking an area by itself once its awaiting defects failed TRIAGE_TRIES jobs, and keeps that through a settle', () => {
    const { cfg, root, c } = withAwaiting();
    noteTriageFailed(cfg, c, ['D1']);
    expect(triageAboveOf(cfg, root)).toEqual(['c']);
    for (let i = 1; i < TRIAGE_TRIES; i++) noteTriageFailed(cfg, c, ['D1']);
    settleTriage(cfg, c, { attempted: [] });
    expect(triageAboveOf(cfg, root)).toEqual([]);
    // A person can still cut it.
    writeCut(cfg, 'triage', ['c']);
    expect(triageAboveOf(cfg, root)).toEqual(['c']);
  });

  it('starts the drain when an area is due, and not without one, a config file, or with a drain live', () => {
    const { cfg, root } = withAwaiting();
    const started: string[][] = [];
    const start = (_c: unknown, _r: string, kind: string, argv: string[]) => { started.push([kind, ...argv]); return { pid: 42, started: true }; };
    const lines: string[] = [];
    expect(startTriageWhenDue(cfg, root, (l: string) => lines.push(l), { start })).toBeNull();
    const filed = { ...cfg, file: '/nowhere/skulkr.config.mjs' };
    expect(startTriageWhenDue(filed, root, (l: string) => lines.push(l), { start })).toBe(42);
    expect(started).toEqual([['triage', 'triage', 'drain']]);
    expect(lines.at(-1)).toMatch(/^triage drain started \(pid 42\) for c: /);
    const live = () => ({ pid: 42, started: false });
    expect(startTriageWhenDue(filed, root, () => {}, { start: live })).toBeNull();
  });

  it('starts nothing where nothing awaits a ruling', () => {
    const { cfg, root } = setUp();
    const start = () => { throw new Error('started'); };
    expect(startTriageWhenDue({ ...cfg, file: '/x' }, root, () => {}, { start })).toBeNull();
  });

  it("holds the drain while a lock stands on git's index, but not for one just taken", () => {
    const { cfg, root } = setUp();
    const lock = join(root, '.git', 'index.lock');
    expect(triageHoldOf(cfg, root)).toBeNull();
    writeFileSync(lock, '');
    expect(triageHoldOf(cfg, root)).toBeNull();
    const old = Date.now() / 1000 - 95 * 60;
    utimesSync(lock, old, old);
    expect(triageHoldOf(cfg, root)).toMatch(/index is locked \(.*index\.lock, 95 min old\)/);
    rmSync(lock);
    expect(triageHoldOf(cfg, root)).toBeNull();
  });

  it('says, and does not throw, when the drain cannot start', () => {
    const { cfg, root } = withAwaiting();
    const lines: string[] = [];
    const start = () => { throw new Error('no node'); };
    expect(startTriageWhenDue({ ...cfg, file: '/x' }, root, (l: string) => lines.push(l), { start })).toBeNull();
    expect(lines).toEqual(['triage drain: not started: no node']);
  });
});
