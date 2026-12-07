import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { resolveConfig } from './config.mjs';
import { fixWordsUnder, withFixWord } from './registryFixes.mjs';

const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

const COMMIT = 'abcdef0123456789';
const KEY = 'ui@abcdef0123';

const project = (records: object[], rulings: object[] = []) => {
  const root = mkdtempSync(join(tmpdir(), 'skulkr-regfix-'));
  dirs.push(root);
  const cfg = resolveConfig({ name: 't', state: join(root, 'state') });
  for (const r of records as { run: number }[]) {
    mkdirSync(join(root, cfg.record.dir, 'scour', `fix-${r.run}`), { recursive: true });
    writeFileSync(join(root, cfg.record.dir, 'scour', `fix-${r.run}`, 'record.json'), JSON.stringify(r));
  }
  if (rulings.length) writeFileSync(join(root, cfg.record.dir, 'scour', 'rulings.jsonl'), rulings.map((r) => `${JSON.stringify(r)}\n`).join(''));
  return fixWordsUnder(cfg, root);
};

const run = (n: number, started: string, batches: object[]) => ({ run: n, area: 'ui', ledgerCommit: COMMIT, started, batches });
const verdict = (id: string, line: string, sha?: string) => ({ id, verdict: null, line, ...(sha ? { sha } : {}) });

const entry = (defect: string, status = 'open', ledger = KEY) => ({
  id: 'd-1', area: 'ui', claim: 'c', status, first: { ledger, commit: COMMIT }, sightings: [{ ledger, defect, occasions: [1], sources: ['claude'] }],
});

describe('the registry reading scour fix runs', () => {
  it('closes a defect a landed batch fixed, keeping the line\'s field order', () => {
    const words = project([run(3, '2026-11-01', [{ n: 1, verify: { ok: true }, commits: 2, branch: 'b', verdicts: [verdict('D1', '[D1] x (scour): fixed 1234567890', '1234567890')] }])]);
    const line = withFixWord(entry('D1'), words);
    expect(line.status).toBe('fixed');
    expect(line.resolved).toEqual({ fix: 3, area: 'ui', verdict: 'fixed', sha: '1234567890' });
    expect(Object.keys(line)).toEqual(['id', 'area', 'claim', 'status', 'resolved', 'first', 'sightings']);
  });

  it('takes no fix from a batch whose verify failed, and the latest run\'s word otherwise', () => {
    const words = project([
      run(3, '2026-11-01', [{ n: 1, verify: { ok: false }, commits: 1, branch: 'b', verdicts: [verdict('D1', '[D1] x (scour): fixed 1234567')] }]),
      run(4, '2026-11-02', [{ n: 1, commits: 0, verdicts: [verdict('D2', '[D2] x (scour): not a defect. by design')] }]),
    ]);
    expect(withFixWord(entry('D1'), words).status).toBe('open');
    expect(withFixWord(entry('D2'), words).status).toBe('dismissed');
  });

  it('closes a defect a guided batch fixed, which has no verify', () => {
    const words = project([run(3, '2026-11-01', [{ n: 1, verify: null, guided: true, commits: 2, branch: 'b', verdicts: [verdict('D1', '[D1] (scour): fixed 1234567890 (guided)', '1234567890')] }])]);
    expect(withFixWord(entry('D1'), words).status).toBe('fixed');
  });

  it('leaves open a defect a guided batch committed no fix for, where an unguided fixer\'s not fixed declines it', () => {
    const words = project([
      run(3, '2026-11-01', [{ n: 1, verify: null, guided: true, commits: 0, branch: 'b', verdicts: [verdict('D1', '[D1] (scour): not fixed (the guided session committed no fix for it)')] }]),
      run(4, '2026-11-02', [{ n: 1, commits: 0, verdicts: [verdict('D2', '[D2] x (scour): not fixed')] }]),
    ]);
    expect(withFixWord(entry('D1'), words).status).toBe('open');
    expect(withFixWord(entry('D2'), words).status).toBe('declined');
  });

  it('lets a later ruling outrank a run, and a later run outrank a ruling', () => {
    const words = project(
      [run(3, '2026-11-01', [{ n: 1, commits: 0, verdicts: [verdict('D1', '[D1] x (scour): question'), verdict('D2', '[D2] x (scour): question')] }]),
        run(5, '2026-11-09', [{ n: 1, verify: { ok: true }, commits: 1, branch: 'b', verdicts: [verdict('D2', '[D2] x (scour): fixed 7654321', '7654321')] }])],
      [{ area: 'ui', commit: COMMIT, id: 'D1', ruling: 'filed', why: 'later', in: 'TODO', date: '2026-11-05' },
        { area: 'ui', commit: COMMIT, id: 'D2', ruling: 'fix', why: 'do it', date: '2026-11-05' }],
    );
    expect(withFixWord(entry('D1'), words)).toMatchObject({ status: 'filed', resolved: { ruling: 'filed', in: 'TODO' } });
    expect(withFixWord(entry('D2'), words)).toMatchObject({ status: 'fixed', resolved: { fix: 5 } });
  });

  it('leaves a defect a later ledger found again open, and one already fixed alone', () => {
    const words = project([run(3, '2026-11-01', [{ n: 1, commits: 0, verdicts: [verdict('D1', '[D1] x (scour): not a defect')] }])]);
    const again = { ...entry('D1'), sightings: [...entry('D1').sightings, { ledger: 'ui@ffffffffff', defect: 'D4', occasions: [2], sources: ['claude'] }] };
    expect(withFixWord(again, words).status).toBe('open');
    const fixed = entry('D1', 'fixed');
    expect(withFixWord(fixed, words)).toBe(fixed);
  });
});
