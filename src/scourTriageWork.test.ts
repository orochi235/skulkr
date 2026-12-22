import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { writeLedger } from './ledger.mjs';
import { ruleGroups, rulingsFileOf } from './scourRulings.mjs';
import { markSymptomsRead } from './scourSymptoms.mjs';
import { askListIn, settleTriage, settledIdsOf, triageWorkOf } from './scourTriageWork.mjs';
import { existsSync, writeFileSync } from 'node:fs';
import { project } from './scourTestKit.ts';

beforeAll(() => {
  Object.assign(process.env, { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' });
});

const setUp = () => {
  const { cfg, git, root } = project();
  const defect = (k: number) => ({ id: `D${k}`, claim: `claim ${k}`, where: `src/f.ts:${k}`, cause: `cause ${k}`, sightings: [1] });
  const ledger = { area: 'src', commit: git('rev-parse', 'main'), files: ['src/f.ts'], occasions: [{}], defects: [1, 2, 3].map(defect) };
  writeLedger(cfg, ledger);
  // Fix run 1 asked a question on D1.
  const runs = [{ n: 1, dir: '/nowhere', jobs: [], record: { area: 'src', ledgerCommit: ledger.commit, started: '2026-01-01T00:00:00.000Z', finished: '2026-01-01T00:00:00.000Z', batches: [{ n: 1, commits: 0, verdicts: [{ id: 'D1', verdict: 'question', line: 'D1 (scour): question — which way?' }] }] } }];
  const work = () => {
    const w = triageWorkOf(cfg, root, 'src', { runs });
    return w && { awaiting: w.awaiting.map((a: { defect: { id: string } }) => a.defect.id), unread: w.unread.map((d: { id: string }) => d.id) };
  };
  return { cfg, git, root, ledger, work };
};

describe('triageWorkOf', () => {
  it('lists awaiting and unread, less what is settled', () => {
    const { cfg, root, ledger, work } = setUp();
    markSymptomsRead(cfg, root, ledger, ['D3'], () => {});
    expect(work()).toEqual({ awaiting: ['D1'], unread: ['D2'] });
    settleTriage(cfg, ledger, { attempted: ['D2'], ask: [] });
    expect(work()).toEqual({ awaiting: ['D1'], unread: [] });
    settleTriage(cfg, ledger, { attempted: [], ask: [{ ids: ['D1'], why: 'changes public API' }] });
    expect(work()).toBeNull();
    expect([...settledIdsOf(cfg, ledger)].sort()).toEqual(['D1', 'D2']);
  });

  it('keeps its marks over a move to main, and reads a fresh ledger again', () => {
    const { cfg, ledger, work } = setUp();
    settleTriage(cfg, ledger, { attempted: ['D2', 'D3'], ask: [] });
    writeLedger(cfg, { ...ledger, reviewAt: 'abc' });
    expect(work()).toEqual({ awaiting: ['D1'], unread: [] });
    writeLedger(cfg, { ...ledger, commit: 'f'.repeat(40) });
    expect(work()?.unread).toEqual(['D1', 'D2', 'D3']);
  });

  it('is null for an area with no ledger', () => {
    const { cfg, root } = setUp();
    expect(triageWorkOf(cfg, root, 'nowhere', { runs: [] })).toBeNull();
  });
});

describe('askListIn', () => {
  it("lists each ledger's asks, with the reason, and none from a ledger since replaced", () => {
    const { cfg, ledger } = setUp();
    settleTriage(cfg, ledger, { ask: [{ ids: ['D1'], why: 'changes public API' }] });
    expect(askListIn(cfg)).toMatchObject([{ area: 'src', ids: ['D1'], why: 'changes public API' }]);
    writeLedger(cfg, { ...ledger, commit: 'f'.repeat(40) });
    expect(askListIn(cfg)).toEqual([]);
  });

  it('drops an id a ruling has settled since the ask, and an entry with none left', () => {
    const { cfg, root, ledger } = setUp();
    settleTriage(cfg, ledger, { ask: [{ ids: ['D1', 'D2'], why: 'a person picks' }, { ids: ['D3'], why: 'UX feel' }] });
    ruleGroups(cfg, root, ledger, [{ ids: ['D1', 'D3'], ruling: 'dismiss', why: 'ruled by hand' }], () => {});
    expect(askListIn(cfg, root)).toMatchObject([{ area: 'src', ids: ['D2'], why: 'a person picks' }]);
  });

  it('keeps an id whose only ruling came before the ask', () => {
    const { cfg, root, ledger } = setUp();
    ruleGroups(cfg, root, ledger, [{ ids: ['D1'], ruling: 'fix', why: 'earlier' }], () => {});
    settleTriage(cfg, ledger, { ask: [{ ids: ['D1'], why: 'asked again' }] });
    expect(askListIn(cfg, root)).toMatchObject([{ ids: ['D1'] }]);
  });
});

describe('ruleGroups', () => {
  it('takes its lines back out when the commit fails', () => {
    const { cfg, git, root, ledger } = setUp();
    writeFileSync(join(root, '.git', 'index.lock'), '');
    expect(() => ruleGroups(cfg, root, ledger, [{ ids: ['D1'], ruling: 'dismiss', why: 'x' }], () => {}, undefined, { lockRetryMs: [5] })).toThrow();
    expect(existsSync(join(root, rulingsFileOf(cfg)))).toBe(false);
    expect(git('status', '--porcelain')).toBe('');
  });

  it('records every group in one commit, and refuses a bad group before writing any', () => {
    const { cfg, git, root, ledger } = setUp();
    const before = git('rev-list', '--count', 'HEAD').trim();
    ruleGroups(cfg, root, ledger, [{ ids: ['D1', 'D2'], ruling: 'fix', why: 'one owner' }, { ids: ['D3'], ruling: 'dismiss', why: 'by design' }], () => {});
    expect(Number(git('rev-list', '--count', 'HEAD').trim())).toBe(Number(before) + 1);
    const lines = () => readFileSync(join(root, rulingsFileOf(cfg)), 'utf8').trim().split('\n');
    expect(lines().map((l) => JSON.parse(l).id)).toEqual(['D1', 'D2', 'D3']);
    expect(() => ruleGroups(cfg, root, ledger, [{ ids: ['D1'], ruling: 'dismiss', why: 'x' }, { ids: ['D9'], ruling: 'fix', why: 'y' }], () => {})).toThrow(/no defect D9/);
    expect(lines()).toHaveLength(3);
  });
});
