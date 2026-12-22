import { describe, expect, it } from 'vitest';
import { delveEntryFor, delveOwnerIn, derivedDelvesOf, fixEntryOf, loggedDelveOf, scourHistoryIn, scourHistoryOf, spotRoundEntryOf, triageHistoryOf, withSpotDefect } from './scourHistory.mjs';
import { seenOutWhy } from './saturation.mjs';

const at = (min: number) => new Date(Date.UTC(2026, 10, 28, 12, 0) + min * 60_000).toISOString();
const occ = (n: number, min: number, source = 'claude') => ({ n, at: at(min), source, costUsd: 1, minutes: 3 });

describe('derivedDelvesOf', () => {
  const ledger = {
    area: 'tiles',
    occasions: [occ(1, -3000, 'codex'), occ(2, 0), occ(3, 3), occ(4, 6), occ(5, 9), occ(6, 12), occ(7, 15)],
    defects: [{ firstOccasion: 1 }, { firstOccasion: 3 }, { firstOccasion: 6 }, { firstOccasion: 7 }],
  };
  it('splits passes an hour apart, and where the log says its delve began, giving that delve its stop reason', () => {
    const runs = derivedDelvesOf('tiles', ledger, () => false, { from: 5, why: 'next new under 20%' });
    expect(runs.map((r) => [r.from, r.to, r.found, r.usd, r.why])).toEqual([
      [1, 1, 1, 1, null], [2, 5, 1, 4, null], [6, 7, 2, 2, 'next new under 20%'],
    ]);
    expect(runs[1]!.started).toBe(at(-3));
  });
  it('reads no delve from an ingested report, so it opens no cycle', () => {
    const ingested = { ...ledger, occasions: [...ledger.occasions, { ...occ(8, 40, 'codex'), kind: 'ingest' }] };
    expect(derivedDelvesOf('tiles', ingested, () => false, null).map((r) => [r.from, r.to])).toEqual([[1, 1], [2, 7]]);
  });
  it('leaves out passes a recorded delve covers', () => {
    expect(derivedDelvesOf('tiles', ledger, (n: number) => n >= 2, null).map((r) => [r.from, r.to])).toEqual([[1, 1]]);
  });
});

describe('delveOwnerIn', () => {
  // apps.draw.src.dev_2 (2026-11-29): passes 1–6 at c1f6644a67, set aside by a fresh delve that reused the id.
  const old = { commit: 'c1f6644a67aa', occasions: [occ(5, 7), occ(6, 9)] };
  const fresh = { commit: 'ae5848da64aa', occasions: [occ(5, 900), occ(6, 903)] };
  const ledgers = [['dev_2.part1', old], ['dev_2', fresh], ['dev_2.c1f6644a67', old], ['other', old]] as const;
  it('gives a line to the set-aside ledger whose passes it ran, by commit where it names one, else by time', () => {
    expect(delveOwnerIn(ledgers, { ledger: 'dev_2', started: at(0), ended: at(9.5), from: 1, to: 6 })).toBe('dev_2.c1f6644a67');
    expect(delveOwnerIn(ledgers, { ledger: 'dev_2', started: at(890), ended: at(904), from: 1, to: 6 })).toBe('dev_2');
    expect(delveOwnerIn(ledgers, { ledger: 'dev_2', commit: 'ae5848da64aa', started: at(0), ended: at(9.5), to: 6 })).toBe('dev_2');
    expect(delveOwnerIn(ledgers, { ledger: 'gone', started: at(0), ended: at(9), to: 6 })).toBe('gone');
  });
});

describe('loggedDelveOf', () => {
  it("reads where a scour.log's delve began and why it stopped", () => {
    const log = 'T saturate tiles at 568f19b0a5: 5 files, 1 occasions so far, sources claude\nT 2/40 claude: …\nT saturate tiles: stopped, the next occasion\'s chance is low\n';
    expect(loggedDelveOf(log)).toEqual({ from: 1, why: "the next occasion's chance is low" });
    expect(loggedDelveOf('')).toBeNull();
  });
});

describe('delveEntryFor', () => {
  it('counts the passes, new defects and spend since the delve began', () => {
    const ledger = { area: 'a', occasions: [occ(1, 0), occ(2, 3), occ(3, 6)], defects: [{ firstOccasion: 1 }, { firstOccasion: 3 }] };
    expect(delveEntryFor('a', ledger, { started: at(0), from: 1, why: 'done' })).toMatchObject({ from: 2, to: 3, found: 1, usd: 2, sources: ['claude'], why: 'done' });
  });
  it('counts no carried-in defect as new, though a pass first saw it here', () => {
    const ledger = { area: 'a', occasions: [occ(1, 0), occ(2, 3)], defects: [{ firstOccasion: 1 }, { firstOccasion: 2, carried: { area: 'b', id: 'D4' } }, { carried: { area: 'b', id: 'D5' } }] };
    expect(delveEntryFor('a', ledger, { started: at(0), from: 0, why: 'done' }).found).toBe(1);
    expect(derivedDelvesOf('a', ledger, () => false, null).map((r) => r.found)).toEqual([1]);
  });
});

describe('fixEntryOf and scourHistoryOf', () => {
  const none = () => new Map();
  it('sums a fix run and puts running runs first, then the newest', () => {
    const fix = fixEntryOf({ n: 3, record: { area: 'x', started: at(0), finished: at(30), batches: [
      { defects: [{ id: 'D1' }, { id: 'D2' }], costUsd: 1 }, { defects: [{ id: 'D3' }], costUsd: 0.5 },
    ] } }, none);
    expect(fix).toMatchObject({ run: 3, areas: ['x'], batches: 2, defects: 3, usd: 1.5, ended: at(30) });
    const rows = scourHistoryOf([{ kind: 'delve', started: at(0), ended: at(60) }, { kind: 'delve', started: at(5), ended: null, running: true }], [fix]);
    expect(rows.map((r) => r.ended)).toEqual([null, at(60), at(30)]);
  });
  it('tallies the states its defects stand in now, one waiting where no state names it', () => {
    const run = { n: 4, record: { area: 'x', batches: [{ defects: [{ id: 'D1' }, { id: 'D2' }, { id: 'D3' }] }] } };
    const states = new Map([['D1', { state: 'fixed' }], ['D2', { state: 'closed', reason: 'ruled fixed' }]]);
    expect(fixEntryOf(run, () => states).tally).toEqual({ open: 1, fixing: 0, fixed: 1, landing: 0, closed: 1, question: 0, later: 0, closedBy: { 'ruled fixed': 1 } });
  });
  it('gives a run over two areas one row, its areas together', () => {
    const run = { n: 5, dir: '/nowhere/fix-5', jobs: [], record: { started: at(0), areas: [
      { area: 'x', batches: [{ defects: [{ id: 'D1' }], verdicts: [{ id: 'D1', verdict: 'fixed' }] }] },
      { area: 'y', batches: [{ defects: [{ id: 'D1' }, { id: 'D2' }], verdicts: [{ id: 'D1', verdict: 'not fixed' }, { id: 'D2', verdict: 'fixed' }] }] },
    ] } };
    const cfg = { state: '/nowhere', saturate: {} } as never;
    const rows = scourHistoryIn(cfg, [], [run], () => null).filter((r: any) => r.kind === 'fix');
    expect(rows.map((r: any) => [r.run, r.areas, r.defects])).toEqual([[5, ['x', 'y'], 3]]);
  });
});

describe('spotRoundEntryOf', () => {
  const d = (area: string, id: string) => ({ area, id, sha: 'abc', at: at(5), subject: 's' });
  it('reads a merged round as its areas, fixed of defects and span, and a live one as running', () => {
    const landed = spotRoundEntryOf({ n: 15, phase: 'landed', start: at(0), landedAt: at(12), fixed: 4, defects: [d('measure', 'D1'), d('anim', 'D16'), d('anim', 'D21'), d('forge', 'D5')] });
    expect(landed).toMatchObject({ kind: 'spot', round: 15, areas: ['measure', 'anim', 'forge'], started: at(0), ended: at(12), defects: 4, fixed: 4, usd: null, running: false });
    const live = spotRoundEntryOf({ n: 16, phase: 'fixing', start: at(20), landedAt: null, fixed: 1, defects: [d('x', 'D2')], size: 12 });
    expect(live).toMatchObject({ ended: null, running: true, defects: 12, fixed: 1 });
    expect(spotRoundEntryOf({ n: 1, phase: 'landed', start: null, landedAt: '2026-12-02T11:36:56-05:00', fixed: 0, defects: [] }).ended).toBe('2026-12-02T16:36:56.000Z');
    expect(scourHistoryOf([], [landed, live]).map((r) => r.round)).toEqual([16, 15]);
  });
});

describe('an open guided run', () => {
  const run = { n: 9, dir: '/x/fix-9', jobs: ['a~b1'], record: { area: 'a', guided: true, started: '2026-12-03T00:00:00Z', batches: [] } };
  const guides = () => [{ ids: ['D1', 'D2', 'D3'] }];
  const states = () => new Map([['D1', { state: 'fixing' }], ['D2', { state: 'fixing' }]]);

  it('holds the defects its guides hand its session while its record holds no batches', () => {
    expect(fixEntryOf(run, states, true, guides)).toMatchObject({ run: 9, guided: true, batches: 1, defects: 3, running: true, tally: { fixing: 2, open: 1 } });
  });

  it("keeps a landed record's own batches", () => {
    const landed = { ...run, record: { ...run.record, batches: [{ defects: [{ id: 'D1' }] }] } };
    expect(fixEntryOf(landed, states, false, guides)).toMatchObject({ batches: 1, defects: 1, tally: { fixing: 1 } });
  });
});

describe('withSpotDefect', () => {
  it('names the defect a delve stopped for a spot fix of, and nothing for another stop', () => {
    expect(withSpotDefect({ kind: 'delve', why: seenOutWhy('D5', 5) }).spotDefect).toBe('D5');
    expect(withSpotDefect({ kind: 'delve', why: seenOutWhy('a defect', 5) }).spotDefect).toBe('a defect');
    expect(withSpotDefect({ kind: 'delve', why: 'reached the limit of 12 occasions' })).not.toHaveProperty('spotDefect');
    expect(withSpotDefect({ kind: 'delve', why: null })).not.toHaveProperty('spotDefect');
  });
});

describe('triageHistoryOf', () => {
  it('reads each triage line as a History row, and leaves delves and splits to their own', () => {
    const rows = triageHistoryOf([
      { kind: 'delve', ledger: 'a', from: 1, to: 2 },
      { kind: 'triage', run: 4, area: 'a', commit: 'c', started: 's', ended: 'e', rulings: 4, fix: 2, dismiss: 1, fixed: 0, filed: 1, read: 5, ask: 1, usd: 0.42 },
      { kind: 'triage', area: 'b', commit: 'c', started: 's', ended: 'e' },
    ]);
    expect(rows[1]).not.toHaveProperty('run');
    expect(rows.slice(0, 1)).toEqual([{ kind: 'triage', run: 4, ledger: 'a', area: 'a', commit: 'c', started: 's', ended: 'e', usd: 0.42, rulings: 4, fix: 2, dismiss: 1, fixed: 0, filed: 1, read: 5, ask: 1, left: 0 }]);
  });
});
