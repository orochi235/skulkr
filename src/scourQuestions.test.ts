import { describe, expect, it } from 'vitest';
import { questionLines, questionsIn } from './scourQuestions.mjs';

type Listed = { id: string; area: string; defects: { id: string; claim: string; where: string; registry?: { status: string } | null }[]; fix: { statuses: Record<string, unknown>; ask: string[] } | null; states: Record<string, { state: string }> };

const defect = (id: string, registry: { status: string } | null = null) => ({ id, claim: `claim ${id}`, where: `src/${id}.ts:1`, registry });
const ledger = (area: string, ids: string[], { statuses = {}, ask = [], states = {}, registry = {} }: { statuses?: Record<string, unknown>; ask?: string[]; states?: Record<string, string>; registry?: Record<string, { status: string }> } = {}): Listed => ({
  id: area,
  area,
  defects: ids.map((id) => defect(id, registry[id] ?? null)),
  fix: { statuses, ask },
  states: Object.fromEntries(ids.map((id) => [id, { state: states[id] ?? 'open' }])),
});
const asked = (area: string, ids: string[], why = 'api') => ({ area, ids, why, date: '2026-12-20T00:00:00.000Z' });

describe('questionsIn', () => {
  it("lists a fix run's question with its run and the fixer's words", () => {
    const list = [ledger('a', ['D1'], { statuses: { D1: { status: 'question', run: 311, why: 'which way?' } }, states: { D1: 'question' } })];
    expect(questionsIn(list, [])).toEqual([{ area: 'a', id: 'D1', claim: 'claim D1', where: 'src/D1.ts:1', kind: 'question', run: 311, fixer: 'which way?', ask: null }]);
  });

  it('lists a design-sized defect the plan set aside', () => {
    const list = [ledger('a', ['D2'], { ask: ['D2'], states: { D2: 'question' } })];
    expect(questionsIn(list, [])).toMatchObject([{ id: 'D2', kind: 'design-sized', run: null, fixer: null }]);
  });

  it('lists a registry question', () => {
    const list = [ledger('a', ['D3'], { registry: { D3: { status: 'question' } }, states: { D3: 'question' } })];
    expect(questionsIn(list, [])).toMatchObject([{ id: 'D3', kind: 'registry' }]);
  });

  it('lists an unread defect triage asked about, with the ask', () => {
    const list = [ledger('a', ['D7'])];
    expect(questionsIn(list, [asked('a', ['D7'])])).toMatchObject([{ id: 'D7', kind: 'asked', ask: { why: 'api', date: '2026-12-20T00:00:00.000Z' } }]);
  });

  it('leaves out an asked defect a ruling stands on, or one closed', () => {
    const ruled = [ledger('a', ['D7'], { statuses: { D7: { status: 'flagged', run: null, ruled: { ruling: 'fix', date: 'x' } } } })];
    expect(questionsIn(ruled, [asked('a', ['D7'])])).toEqual([]);
    const closed = [ledger('a', ['D7'], { states: { D7: 'closed' } })];
    expect(questionsIn(closed, [asked('a', ['D7'])])).toEqual([]);
  });

  it("lists a defect both held and asked once, its kind the held one's, the ask attached", () => {
    const list = [ledger('a', ['D1'], { statuses: { D1: { status: 'question', run: 4 } }, states: { D1: 'question' } })];
    const got = questionsIn(list, [asked('a', ['D1'], 'yours')]);
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ kind: 'question', run: 4, ask: { why: 'yours' } });
  });

  it('skips set-aside ledgers', () => {
    const aside = { ...ledger('a', ['D1'], { states: { D1: 'question' } }), id: 'a@1234567' };
    expect(questionsIn([aside], [])).toEqual([]);
  });

  it('orders by area as listed, then by defect number', () => {
    const list = [ledger('b', ['D10', 'D2'], { states: { D10: 'question', D2: 'question' }, ask: ['D10', 'D2'] }), ledger('a', ['D1'], { states: { D1: 'question' }, ask: ['D1'] })];
    expect(questionsIn(list, []).map((q: { area: string; id: string }) => `${q.area} ${q.id}`)).toEqual(['b D2', 'b D10', 'a D1']);
  });
});

describe('questionLines', () => {
  it('prints each area, then its questions', () => {
    const list = [ledger('a', ['D1', 'D7'], { statuses: { D1: { status: 'question', run: 3, why: 'which?' } }, states: { D1: 'question' } })];
    expect(questionLines(questionsIn(list, [asked('a', ['D7'])]))).toEqual([
      'a',
      '  D1  question (fix run 3): claim D1',
      '    where: src/D1.ts:1',
      '    fixer: which?',
      '  D7  asked: claim D7',
      '    where: src/D7.ts:1',
      '    triage asked: api',
    ]);
  });

  it('says so when nothing waits', () => {
    expect(questionLines([])).toEqual(['nothing awaits a ruling']);
  });

  it("lists one area's alone, naming it when nothing there waits", () => {
    const list = [ledger('a', ['D1'], { states: { D1: 'question' }, ask: ['D1'] }), ledger('b', ['D2'], { states: { D2: 'question' }, ask: ['D2'] })];
    expect(questionLines(questionsIn(list, []), 'b')).toEqual(['b', '  D2  design-sized: claim D2', '    where: src/D2.ts:1']);
    expect(questionLines(questionsIn(list, []), 'c')).toEqual(['c: nothing awaits a ruling']);
  });
});
