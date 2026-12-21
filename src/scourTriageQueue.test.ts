import { beforeAll, describe, expect, it } from 'vitest';
import { writeLedger } from './ledger.mjs';
import { cutOf, writeCut } from './scourCut.mjs';
import { writeFixQueue } from './scourFixQueue.mjs';
import { scourTriageCommand, triageAboveOf, triageQueueIn, triageQueueLines } from './scourTriageQueue.mjs';
import { settleTriage } from './scourTriageWork.mjs';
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
