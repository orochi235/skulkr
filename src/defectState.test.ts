import { describe, expect, it } from 'vitest';
import { defectStatesOf, tallyOf } from './defectState.mjs';
import { openTestFor } from './scourFixStatus.mjs';

const fixed = (run: number) => ({ status: 'fixed', run, branch: `scour${run}-a-b1`, verified: true });
const reg = (status: string) => ({ status });
const run = (n: number, stage: string, areas: object[] = [], started = '2026-12-01T00:00:00Z') =>
  ({ n, dir: `/nowhere/fix-${n}`, jobs: [], record: { started }, started, stage, areas });
const area = (name: string, n: number, batches: object[], ledgerCommit: string | null = null) =>
  ({ area: name, ledgerCommit, size: null, batches, landing: null, run: n, dir: `/nowhere/fix-${n}` });
const batch = (n: number, verdicts: [string, string][], ok = true) =>
  ({ n, branch: `b${n}`, commits: 1, verify: { ok }, verdicts: verdicts.map(([id, verdict]) => ({ id, verdict, line: null })) });
const ids = (n: number, from = 1) => Array.from({ length: n }, (_, k) => `D${k + from}`);
const row = (states: Map<string, { state: string, reason: string | null, tile: string }>, id: string) => {
  const s = states.get(id)!;
  return [s.state, s.reason, s.tile];
};

describe('defectStatesOf over a served shelf', () => {
  it('reads one state per defect from its fix entry, its registry line and its run landing', () => {
    const states = defectStatesOf({
      area: 'a', commit: 'c',
      fix: { ask: ['D7'], statuses: {
        D1: fixed(1), D2: fixed(2), D3: fixed(2), D4: { status: 'not fixed', run: 1, branch: 'b', verified: true },
        D5: { status: 'fixing', run: 2, branch: null, stage: 'checking' }, D6: { ...fixed(2), verified: false },
      } },
      defects: [{ id: 'D1', registry: null }, { id: 'D3', registry: reg('fixed') }, { id: 'D4', registry: reg('declined') }, { id: 'D8', registry: reg('question') }],
    }, [run(1, 'landed'), run(2, 'fixing')]);
    expect(row(states, 'D1')).toEqual(['closed', 'landed', 'fixed']);
    expect(row(states, 'D2')).toEqual(['fixed', null, 'merging']);
    // The registry says fixed: closed, though its own run has not landed.
    expect(row(states, 'D3')).toEqual(['closed', 'registry', 'fixed']);
    expect(row(states, 'D4')).toEqual(['closed', 'registry', 'declined']);
    expect(row(states, 'D5')).toEqual(['fixing', null, 'checking']);
    // A fix whose verify failed is not a fix.
    expect(row(states, 'D6')).toEqual(['open', null, 'not fixed']);
    expect(row(states, 'D7')).toEqual(['question', null, 'waiting']);
    expect(row(states, 'D8')).toEqual(['question', null, 'waiting']);
    expect(states.get('D2')!.run).toBe(2);
  });

  it('closes a dismissal or duplicate from a batch whose verify failed, but not its fix', () => {
    const unverified = (status: string) => ({ status, run: 2, branch: 'b', verified: false });
    const states = defectStatesOf({ area: 'a', commit: 'c', fix: { ask: [], statuses: { D1: unverified('not a defect'), D2: unverified('duplicate'), D3: unverified('fixed') } }, defects: [] }, [run(2, 'fixing')]);
    expect(row(states, 'D1')).toEqual(['closed', 'dismissed', 'not a defect']);
    expect(row(states, 'D2')).toEqual(['closed', 'duplicate', 'duplicate']);
    expect(row(states, 'D3')).toEqual(['open', null, 'not fixed']);
  });

  it('tallies a plan with a landed run, an unlanded one and a registry closing', () => {
    const states = defectStatesOf({
      area: 'a', commit: 'c',
      fix: { ask: [], statuses: { D1: fixed(2), D2: { status: 'not fixed', run: 2, branch: 'b', verified: true }, D3: fixed(1), D8: fixed(2), D9: fixed(2) } },
      defects: [{ id: 'D2', registry: reg('declined') }],
    }, [run(1, 'landed'), run(2, 'fixing')]);
    expect(tallyOf(states.values())).toEqual({ open: 0, fixing: 0, fixed: 3, landing: 0, closed: 2, question: 0, closedBy: { landed: 1, registry: 1 } });
  });
});

describe('drive 723', () => {
  const ledger = { area: 'x', commit: 'c0', defects: ids(13).map((id) => ({ id })) };
  const rulings = [
    ...ids(4, 9).map((id) => ({ area: 'x', id, ruling: 'fixed', why: 'fixed by hand', date: '2026-12-02T00:00:00Z' })),
    { area: 'x', id: 'D13', ruling: 'dismiss', why: 'no defect', date: '2026-12-02T00:00:00Z' },
  ];
  const drive = (stage: string) => [run(723, stage, [area('x', 723, [batch(1, [...ids(8).map((id): [string, string] => [id, 'fixed']), ...ids(5, 9).map((id): [string, string] => [id, 'question'])])])])];

  it('counts 8 fixed on the unlanded run and 5 closed by rulings', () => {
    const states = defectStatesOf(ledger, drive('fixing'), rulings);
    expect(tallyOf(states.values())).toEqual({ open: 0, fixing: 0, fixed: 8, landing: 0, closed: 5, question: 0, closedBy: { 'ruled fixed': 4, dismissed: 1 } });
    expect(ledger.defects.filter(openTestFor(ledger, drive('fixing'), new Map(), rulings))).toEqual([]);
  });

  it('closes all 13 once the run lands', () => {
    expect(tallyOf(defectStatesOf(ledger, drive('landed'), rulings).values())).toMatchObject({ open: 0, fixed: 0, landing: 0, closed: 13, closedBy: { landed: 8, 'ruled fixed': 4, dismissed: 1 } });
  });

  it('shows the fixes as landing while the run is past fixing', () => {
    expect(tallyOf(defectStatesOf(ledger, drive('gate'), rulings).values())).toMatchObject({ fixed: 0, landing: 8, closed: 5 });
  });
});

describe('review focus', () => {
  it('an area in two runs takes the newest run\'s verdicts', () => {
    const ledger = { area: 'x', commit: 'c0', defects: ids(2).map((id) => ({ id })) };
    const runs = [
      run(5, 'landed', [area('x', 5, [batch(1, [['D1', 'fixed'], ['D2', 'fixed']])])]),
      run(9, 'fixing', [area('x', 9, [batch(1, [['D1', 'not fixed']])])]),
    ];
    const states = defectStatesOf(ledger, runs);
    expect(states.get('D1')).toMatchObject({ state: 'open', run: 9 });
    expect(states.get('D2')).toMatchObject({ state: 'closed', reason: 'landed', run: 5 });
  });

  it('a run that ended without landing leaves its verified fixes fixed, not open', () => {
    const ledger = { area: 'x', commit: 'c0', defects: ids(2).map((id) => ({ id })) };
    const runs = [run(4, 'ended', [area('x', 4, [batch(1, [['D1', 'fixed'], ['D2', 'not fixed']])])])];
    const states = defectStatesOf(ledger, runs);
    expect(states.get('D1')).toMatchObject({ state: 'fixed', reason: null, run: 4, tile: 'merging' });
    expect(states.get('D2')).toMatchObject({ state: 'open' });
    expect(ledger.defects.filter(openTestFor(ledger, runs)).map((d) => d.id)).toEqual(['D2']);
  });

  it('a carried defect keeps its donor run\'s verdict, and one moved out is closed here', () => {
    const ledger = { area: 'y', commit: 'c1', defects: [
      { id: 'D1', carried: { area: 'x', commit: 'c0', id: 'D4' } },
      { id: 'D2', movedTo: { area: 'z', id: 'D1' } },
    ] };
    const runs = [run(3, 'landed', [area('x', 3, [batch(1, [['D4', 'fixed']])], 'c0')])];
    const states = defectStatesOf(ledger, runs);
    expect(states.get('D1')).toMatchObject({ state: 'closed', reason: 'landed', run: 3 });
    expect(states.get('D2')).toMatchObject({ state: 'closed', reason: 'moved', tile: 'moved' });
  });

  it('a fix run that starts after a ruling outranks it', () => {
    const ledger = { area: 'x', commit: 'c0', defects: [{ id: 'D1' }] };
    const rulings = [{ area: 'x', id: 'D1', ruling: 'fix', why: 'do it', date: '2026-11-30T00:00:00Z' }];
    const runs = [run(6, 'fixing', [area('x', 6, [batch(1, [['D1', 'fixed']])])])];
    expect(defectStatesOf(ledger, runs, rulings).get('D1')).toMatchObject({ state: 'fixed', run: 6 });
    expect(ledger.defects.filter(openTestFor(ledger, runs, new Map(), rulings))).toEqual([]);
  });
});
