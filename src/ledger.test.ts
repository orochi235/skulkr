import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { resolveConfig } from './config.mjs';
import { allNew, emptyLedger, keepReview, ledgerMatchPrompt, ledgerOf, matchOf, removeLedger, severityOf, withOccasion, writeLedger } from './ledger.mjs';

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const occ = (n: number, source = 'claude') => ({ n, source, kind: 'review', file: '', costUsd: 0, minutes: 0, at: '' });
const two = () => withOccasion(emptyLedger('a', 'c0ffee', ['a/x.ts']), occ(1), allNew([
  { claim: 'drops the last row', where: 'a/x.ts:3', body: '- where: a/x.ts:3\n- severity: High' },
  { claim: 'leaks a timer', where: 'a/x.ts:9', body: '' },
]));

describe('withOccasion', () => {
  it('numbers new defects and records who saw them', () => {
    const l = two();
    expect(l.defects).toMatchObject([
      { id: 'D1', claim: 'drops the last row', severity: 'high', firstOccasion: 1, sightings: [1], sources: { claude: [1] } },
      { id: 'D2', firstOccasion: 1, severity: '' },
    ]);
    expect(l.occasions).toMatchObject([{ n: 1, findings: 2 }]);
  });

  it('adds a sighting once per occasion, by source, and appends new defects after the highest id', () => {
    const match = matchOf(JSON.stringify({ sightings: [{ finding: 0, defect: 'D2' }, { finding: 1, defect: 'D2' }], new: [{ finding: 2, claim: 'x', where: 'y' }] }), two(), [{}, {}, {}]);
    const l = withOccasion(two(), occ(2, 'codex'), match);
    expect(l.defects.find((d: { id: string }) => d.id === 'D2')).toMatchObject({ sightings: [1, 2], sources: { claude: [1], codex: [2] } });
    expect(l.defects.at(-1)).toMatchObject({ id: 'D3', firstOccasion: 2, sources: { codex: [2] } });
    expect(l.occasions.at(-1)).toMatchObject({ n: 2, source: 'codex', findings: 3 });
  });

  it('gives a defect no occasion had sighted (one imported from another source) its first occasion when one does', () => {
    const unseen = { ...emptyLedger('a', 'c0ffee', ['a/x.ts']), defects: [{ id: 'D1', claim: 'x', where: 'y', firstOccasion: null, sightings: [], sources: {}, source: 'codex' }] };
    const l = withOccasion(unseen, occ(1), { findings: [{}], sightings: [{ finding: 0, defect: 'D1' }], new: [] });
    expect(l.defects[0]).toMatchObject({ firstOccasion: 1, sightings: [1] });
  });
});

describe('matchOf', () => {
  const ledger = two();
  it('accepts a reply in prose or a fence, a finding sighting two defects, and a repeat within the report', () => {
    const reply = 'Here:\n```json\n{"sightings": [{"finding": 0, "defect": "D1"}, {"finding": 0, "defect": "D2"}], "new": [{"finding": 1, "claim": "c", "where": "w", "severity": "Low"}], "same": [{"finding": 2, "as": 1}]}\n```';
    expect(matchOf(reply, ledger, [{ claim: 'a', where: '' }, { claim: 'b', where: '' }, { claim: 'b2', where: '' }])).toMatchObject({
      sightings: [{ finding: 0, defect: 'D1' }, { finding: 0, defect: 'D2' }], new: [{ finding: 1, severity: 'low' }],
    });
  });

  it('takes a finding that sights a ledger defect and adds a new one', () => {
    const got = matchOf('{"sightings": [{"finding": 0, "defect": "D1"}], "new": [{"finding": 0, "claim": "c"}, {"finding": 1, "claim": "d"}]}', ledger, [{}, {}]);
    expect(got.sightings).toEqual([{ finding: 0, defect: 'D1' }]);
    expect(got.new.map((n: any) => n.finding)).toEqual([0, 1]);
  });

  it('takes an ingest reply\'s own findings', () => {
    const got = matchOf('{"findings": [{"claim": "k", "where": "w"}], "new": [{"finding": 0, "claim": "k", "where": "w"}]}', ledger, undefined);
    expect(got.findings).toEqual([{ claim: 'k', where: 'w' }]);
  });

  it('throws on a finding left out, counted twice, an unknown id, an index out of range, or no JSON', () => {
    const f = [{}, {}];
    expect(() => matchOf('{"new": [{"finding": 0, "claim": "c"}]}', ledger, f)).toThrow(/1 are not accounted/);
    expect(() => matchOf('{"new": [{"finding": 0, "claim": "c"}, {"finding": 1, "claim": "c"}], "same": [{"finding": 0, "as": 1}]}', ledger, f)).toThrow(/twice/);
    expect(() => matchOf('{"sightings": [{"finding": 0, "defect": "D9"}, {"finding": 1, "defect": "D1"}]}', ledger, f)).toThrow(/D9/);
    expect(() => matchOf('{"sightings": [{"finding": 2, "defect": "D1"}]}', ledger, f)).toThrow(/finding 2/);
    expect(() => matchOf('{"new": [{"finding": 0, "claim": "c"}], "same": [{"finding": 1, "as": 5}]}', ledger, f)).toThrow(/not a new defect/);
    expect(() => matchOf('no idea', ledger, f)).toThrow();
    expect(() => matchOf('{"new": []}', ledger, undefined)).toThrow(/no `findings`/);
  });
});

describe('defects fixed in the code reviewed', () => {
  const fixed = new Map([['D1', 16]]);
  const findings = [{ claim: 'drops the final row', where: 'a/x.ts:4', severity: 'high' }, { claim: 'leaks a timer', where: 'a/x.ts:9' }];

  it('lists them apart in the prompt, and nothing changes with none', () => {
    const with_ = ledgerMatchPrompt('brief', two(), { findings }, fixed);
    expect(with_).toContain('# Fixed in the code reviewed');
    expect(with_.split('# Fixed in the code reviewed')[0]).not.toContain('D1. drops the last row');
    expect(with_.split('# Fixed in the code reviewed')[1]).toContain('D1. drops the last row');
    expect(ledgerMatchPrompt('brief', two(), { findings })).not.toContain('Fixed in the code');
  });

  it('turns a sighting of one into a new defect that recurs it, and keeps a sighting of an open one', () => {
    const match = matchOf(JSON.stringify({ sightings: [{ finding: 0, defect: 'D1' }, { finding: 1, defect: 'D2' }] }), two(), findings, fixed);
    expect(match.sightings).toEqual([{ finding: 1, defect: 'D2' }]);
    expect(match.new).toEqual([{ finding: 0, claim: 'drops the final row', where: 'a/x.ts:4', severity: 'high', recurs: 'D1' }]);
    const l = withOccasion(two(), occ(2, 'codex'), match);
    expect(l.defects.find((d: { id: string }) => d.id === 'D1')).toMatchObject({ sightings: [1] });
    expect(l.defects.at(-1)).toMatchObject({ id: 'D3', recurs: 'D1', sightings: [2] });
  });

  it("drops the sighting where the finding sights an open defect too, and keeps a new defect's own recurs", () => {
    const reply = { sightings: [{ finding: 0, defect: 'D1' }, { finding: 0, defect: 'D2' }], new: [{ finding: 1, claim: 'leaks', where: 'w', recurs: 'D1' }] };
    const match = matchOf(JSON.stringify(reply), two(), findings, fixed);
    expect(match.sightings).toEqual([{ finding: 0, defect: 'D2' }]);
    expect(match.new).toEqual([{ finding: 1, claim: 'leaks', where: 'w', severity: '', recurs: 'D1' }]);
  });
});

describe('ledgerMatchPrompt', () => {
  it('lists the ledger, then the findings numbered from 0 or the whole report', () => {
    const p = ledgerMatchPrompt('BRIEF', two(), { findings: [{ claim: 'k', where: 'w' }] });
    expect(p).toContain('D1. drops the last row\n   where: a/x.ts:3');
    expect(p).toContain('0. k\n   where: w');
    expect(ledgerMatchPrompt('BRIEF', emptyLedger('a', 'c', []), { raw: 'WHOLE' })).toMatch(/\(empty\)[\s\S]*whole[\s\S]*WHOLE/);
  });
});

describe('on disk', () => {
  it('writes, reads back, keeps reviews, and removes the lot', () => {
    const cfg = resolveConfig({ state: mkdtempSync(join(tmpdir(), 'skulkr-ledger-')) });
    dirs.push(cfg.state);
    expect(ledgerOf(cfg, 'a')).toBeUndefined();
    writeLedger(cfg, two());
    expect(ledgerOf(cfg, 'a')).toEqual(two());
    const file = keepReview(cfg, 'a', 3, 'gpt 5', 'raw');
    expect(file).toBe('reviews/03-gpt-5.md');
    expect(readFileSync(join(cfg.state, 'scour/a', file), 'utf8')).toBe('raw');
    expect(removeLedger(cfg, 'a')).toBe(true);
    expect(existsSync(join(cfg.state, 'scour/a'))).toBe(false);
    expect(removeLedger(cfg, 'a')).toBe(false);
  });

  it('reads a severity line in either bold form', () => {
    expect(severityOf({ body: '- **severity:** Medium' })).toBe('medium');
    expect(severityOf({ body: 'nothing' })).toBe('');
  });
});
