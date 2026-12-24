import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { resolveConfig } from './config.mjs';
import { loggingSay } from './delveLive.mjs';
import { takeLease } from './lease.mjs';
import { allNew, emptyLedger, ledgerDirOf, withOccasion, writeLedger } from './ledger.mjs';
import { ledgerListLines, ledgerListOf } from './saturationList.mjs';
import { experimentCommand } from './scourExperiment.mjs';

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe('skulkr saturate ls', () => {
  it('sums up each ledger with its defects, an unsighted one marked as found only by its source', () => {
    const state = mkdtempSync(join(tmpdir(), 'skulkr-satls-'));
    dirs.push(state);
    const cfg = resolveConfig({ name: 'proj', state });
    const occ = (n: number, source: string) => ({ n, source, kind: 'review', file: '', costUsd: 0.5, minutes: 1, at: `2026-11-25T0${n}:00:00Z` });
    let ledger = withOccasion(emptyLedger('src', 'c0ffee', ['src/x.ts', 'src/y.ts']), occ(1, 'claude'), allNew([{ claim: 'A', where: 'src/x.ts:1', body: '' }]));
    ledger = withOccasion(ledger, occ(2, 'codex'), { findings: [{}], sightings: [{ finding: 0, defect: 'D1' }], new: [] });
    ledger.defects.push({ id: 'D2', claim: 'B', where: 'src/y.ts:2', severity: 'low', firstOccasion: null, sightings: [], sources: {}, source: 'codex' });
    writeLedger(cfg, ledger);
    const [only] = ledgerListOf(cfg);
    expect(only).toMatchObject({ id: 'src', area: 'src', files: 2, occasions: 2, sources: { claude: 1, codex: 1 }, costUsd: 1, distinct: 2, updated: '2026-11-25T02:00:00Z' });
    expect(only.defects).toEqual([
      { id: 'D1', claim: 'A', where: 'src/x.ts:1', severity: '', sightings: 2, recurrent: false, seenAt: [1, 2], firstOccasion: 1, sources: ['claude', 'codex'], onlyBy: null, registry: null },
      { id: 'D2', claim: 'B', where: 'src/y.ts:2', severity: 'low', sightings: 0, recurrent: false, seenAt: [], firstOccasion: null, sources: [], onlyBy: 'codex', registry: null },
    ]);
    expect(ledgerListLines([only])[1]).toMatch(/^src\s+–\s+2\s+2\s+/);
    expect(only.priceBy).toBe('defect');
    expect(ledgerListLines([only])).toHaveLength(2);
    expect(only.running).toBeNull();
    const waiting = { state: 'open', reason: null, run: null, tile: 'waiting' };
    expect(only.states).toEqual({ D1: waiting, D2: waiting });
  });

  it('names the models whose passes reported a defect, by source, and none for passes that recorded none', () => {
    const state = mkdtempSync(join(tmpdir(), 'skulkr-satls-'));
    dirs.push(state);
    const cfg = resolveConfig({ name: 'proj', state });
    const occ = (n: number, source: string, model?: string) => ({ n, source, ...(model ? { model } : {}), kind: 'review', file: '', costUsd: 0.5, minutes: 1, at: `2026-12-24T0${n}:00:00Z` });
    const again = { findings: [{}], sightings: [{ finding: 0, defect: 'D1' }], new: [] };
    let ledger = withOccasion(emptyLedger('src', 'c0ffee', ['src/x.ts']), occ(1, 'claude'), allNew([{ claim: 'A', where: 'src/x.ts:1', body: '' }]));
    ledger = withOccasion(ledger, occ(2, 'codex', 'gpt-a'), again);
    ledger = withOccasion(ledger, occ(3, 'codex', 'gpt-b'), again);
    ledger = withOccasion(ledger, occ(4, 'codex', 'gpt-c'), { findings: [], sightings: [], new: [] });
    writeLedger(cfg, ledger);
    const [only] = ledgerListOf(cfg);
    expect(only.defects[0]).toMatchObject({ sources: ['claude', 'codex'], models: { codex: ['gpt-a', 'gpt-b'] } });
    expect(only.passes.map((p: { model?: string }) => p.model)).toEqual([undefined, 'gpt-a', 'gpt-b', 'gpt-c']);
  });

  it("serves a set-aside ledger's defect states from the fix runs on its own commit, and no tally", () => {
    const state = mkdtempSync(join(tmpdir(), 'skulkr-satls-'));
    dirs.push(state);
    const cfg = resolveConfig({ name: 'proj', state });
    const ledger = withOccasion(emptyLedger('src', 'c0ffee', ['src/x.ts']), { n: 1, source: 'claude', kind: 'review', file: '', costUsd: 0, minutes: 1, at: '2026-11-25T01:00:00Z' }, allNew([{ claim: 'A', where: 'src/x.ts:1', body: '' }]));
    mkdirSync(ledgerDirOf(cfg, 'src.c0ffee'), { recursive: true });
    writeFileSync(join(ledgerDirOf(cfg, 'src.c0ffee'), 'ledger.json'), JSON.stringify(ledger));
    const run = (n: number, ledgerCommit: string, verdict: string) => ({
      n, dir: join(state, `fix-${n}`), jobs: [], record: { finished: true, areas: [{ area: 'src', ledgerCommit, batches: [{ n: 1, verdicts: [{ id: 'D1', verdict }] }] }] },
    });
    // Run 2 fixed the D1 of a later ledger on the area, not this one's.
    const aside = ledgerListOf(cfg, undefined, [run(1, 'c0ffee', 'not a defect'), run(2, 'beef', 'fixed')] as never).find((l) => l.id === 'src.c0ffee');
    expect(aside?.states).toMatchObject({ D1: { state: 'closed', reason: 'dismissed', run: 1 } });
    expect(aside?.tally).toBeNull();
  });

  it("carries an area's experiment tag, set by `scour experiment` beside the ledger, and drops it once cleared", () => {
    const state = mkdtempSync(join(tmpdir(), 'skulkr-satls-'));
    dirs.push(state);
    const cfg = resolveConfig({ name: 'proj', state });
    const occ = (n: number) => ({ n, source: 'claude', kind: 'review', file: '', costUsd: 0.5, minutes: 1, at: `2026-11-25T0${n}:00:00Z` });
    writeLedger(cfg, withOccasion(emptyLedger('src', 'c0ffee', ['src/x.ts']), occ(1), allNew([{ claim: 'A', where: 'src/x.ts:1', body: '' }])));
    expect(ledgerListOf(cfg)[0].experiment).toBeNull();
    experimentCommand(cfg, ['src', 're-delve'], { fromPass: '1' }, () => {});
    expect(ledgerListOf(cfg)[0].experiment).toMatchObject({ name: 're-delve', kind: 'delve', fromPass: 1 });
    experimentCommand(cfg, ['src'], { clear: true }, () => {});
    expect(ledgerListOf(cfg)[0].experiment).toBeNull();
  });

  it('gives the price and limit per defect/kloc under priceBy kloc, and no price where the lines are not known', () => {
    const state = mkdtempSync(join(tmpdir(), 'skulkr-satls-'));
    dirs.push(state);
    const cfg = resolveConfig({ name: 'proj', state, saturate: { priceBy: 'kloc', stopUsdPerDefect: 2.5 } });
    const occ = (n: number) => ({ n, source: 'claude', kind: 'review', file: '', costUsd: 1, minutes: 1 });
    let ledger = withOccasion(emptyLedger('src', 'c0ffee', ['src/x.ts']), occ(1), allNew([{ claim: 'A', where: 'src/x.ts:1', body: '' }, { claim: 'B', where: 'src/x.ts:2', body: '' }]));
    ledger = withOccasion(ledger, occ(2), { findings: [{}, {}], sightings: [{ finding: 0, defect: 'D1' }], new: [{ claim: 'C', where: 'src/x.ts:3', body: '' }] });
    writeLedger(cfg, { ...ledger, lines: 2000 });
    writeLedger(cfg, { ...ledger, area: 'lib', files: ['lib/x.ts'] });
    const [lib, src] = ledgerListOf(cfg);
    expect(src).toMatchObject({ priceBy: 'kloc', limit: { usd: 2.5, text: '$2.50 per defect/kloc' } });
    expect(src.nextUsd).toBeGreaterThan(0);
    expect(lib).toMatchObject({ priceBy: 'kloc', lines: null, nextUsd: null });
    expect(ledgerListLines([lib, src]).at(-1)).toMatch(/per defect\/kloc; – where an area's lines are not known/);
  });

  it('says what a live process holding a ledger is doing: its lease, its jobs out, and its own log', () => {
    const state = mkdtempSync(join(tmpdir(), 'skulkr-satls-'));
    dirs.push(state);
    const cfg = resolveConfig({ name: 'proj', state });
    writeLedger(cfg, emptyLedger('src', 'c0ffee', ['src/x.ts']));
    const dir = ledgerDirOf(cfg, 'src');
    const release = takeLease(join(dir, 'lock'), { saturate: 'src', does: 'delve', max: 12 })!;
    try {
      const say = loggingSay(cfg, 'src', () => {});
      say('saturate src at c0ffee: 1 files');
      say('1/12 claude: 2 findings, 2 new');
      mkdirSync(join(dir, 'jobs', '02-claude'), { recursive: true });
      writeFileSync(join(dir, 'jobs', '02-claude', 'review.log'), 'onto: progress 3/14\nskulkr: finding {"claim":"x"}\n\x1b[31monto: progress 5/14\x1b[0m\n');
      mkdirSync(join(dir, 'jobs', '03-codex'), { recursive: true });
      const [only] = ledgerListOf(cfg);
      expect(only.running).toMatchObject({
        pid: process.pid, does: 'delve', max: 12,
        jobs: [
          { key: '02-claude', step: 'review', line: 'skulkr: finding {"claim":"x"}', progress: { done: 5, of: 14 } },
          { key: '03-codex', step: null, line: null, progress: null },
        ],
      });
      expect(only.running!.log.map((l: string) => l.replace(/^\S+ /, ''))).toEqual(['saturate src at c0ffee: 1 files', '1/12 claude: 2 findings, 2 new']);
    } finally {
      release();
    }
    expect(ledgerListOf(cfg)[0].running).toBeNull();
  });
});

describe('a live fix run', () => {
  it("shows its batches' jobs, read from its run directory and keyed by batch, leaving out those its record holds", () => {
    const state = mkdtempSync(join(tmpdir(), 'skulkr-fixlive-'));
    dirs.push(state);
    const cfg = resolveConfig({ name: 'proj', state });
    writeLedger(cfg, emptyLedger('core', 'c0ffee', ['src/x.ts']));
    const jobs = join(state, 'scour', 'fix-3', 'jobs', 'core~b2');
    mkdirSync(jobs, { recursive: true });
    writeFileSync(join(jobs, 'fix.log'), 'skulkr: says: reading useKeyDrag\n');
    const finished = join(state, 'scour', 'fix-3', 'jobs', 'core~b1');
    mkdirSync(finished, { recursive: true });
    writeFileSync(join(finished, 'fix.log'), 'done\n');
    writeFileSync(join(state, 'scour', 'fix-3', 'record.json'), JSON.stringify({ batches: [{ n: 1 }] }));
    const release = takeLease(join(ledgerDirOf(cfg, 'core'), 'lock'), { saturate: 'core', does: 'fix', max: 5, jobs: 'fix-3' })!;
    try {
      const [ledger] = ledgerListOf(cfg, undefined);
      expect(ledger!.running).toMatchObject({ does: 'fix', max: 5, jobs: [{ key: 'b2', step: 'fix', line: 'skulkr: says: reading useKeyDrag' }] });
      expect(ledger!.running!.jobs).toHaveLength(1);
    } finally {
      release();
    }
  });
});

describe('fixLandingsOf', () => {
  it('gives each landed fix run on the area the last pass done by its finish', async () => {
    const { fixLandingsOf } = await import('./fixSpend.mjs');
    const runs = [
      { n: 5, record: { area: 'a', finished: '2026-11-28T12:00:00Z', landing: 'main fast-forwarded to abc and pushed to origin' } },
      { n: 6, record: { area: 'a', finished: '2026-11-28T14:00:00Z', landing: 'gate red' } },
      { n: 7, record: { area: 'b', finished: '2026-11-28T12:00:00Z', landing: 'main fast-forwarded to def' } },
    ];
    const occasions = [{ n: 1, at: '2026-11-28T10:00:00Z' }, { n: 2, at: '2026-11-28T11:00:00Z' }, { n: 3, at: '2026-11-28T13:00:00Z' }];
    expect(fixLandingsOf(runs, 'a', occasions)).toEqual([{ run: 5, after: 2 }]);
  });
});

describe('carriedLandingsOf', () => {
  it('gives the landed runs on a former area that carried defects took their fix from', async () => {
    const { carriedLandingsOf } = await import('./fixSpend.mjs');
    const runs = [
      { n: 25, record: { area: 'p', finished: '2026-12-07T16:15:00Z', landing: 'main fast-forwarded to c7a and pushed to origin' } },
      { n: 26, record: { area: 'p', finished: '2026-12-07T17:00:00Z', landing: 'gate red' } },
      { n: 30, record: { area: 'p.x', finished: '2026-12-07T18:00:00Z', landing: 'main fast-forwarded to d8b' } },
    ];
    const statuses = {
      D1: { status: 'fixed', run: 25, carried: { area: 'p', id: 'D1' } },
      D2: { status: 'fixed', run: 26, carried: { area: 'p', id: 'D2' } },
      D3: { status: 'fixed', run: 30 },
    };
    expect(carriedLandingsOf(runs, statuses)).toEqual([25]);
  });

  it("keeps an area a fix run holds on the delve queue, locked, last, and leaves out a live delve's, which the page lists apart", async () => {
    const { project } = await import('./scourTestKit.ts');
    const { scourQueueIn } = await import('./saturationList.mjs');
    const { cfg, root } = project(['src', 'lib', 'app']);
    const list = [{ area: 'src', running: { does: 'fix', run: 3 } }, { area: 'lib', running: { does: 'delve' } }];
    const { ids } = scourQueueIn(cfg, root, list, []);
    expect(ids).toContain('src');
    expect(ids).toContain('app');
    expect(ids).not.toContain('lib');
    expect(ids.at(-1)).toBe('src');
    // Every area but the live delve's is listed, as the page's area count counts them.
    expect([...ids].sort()).toEqual(['app', 'src']);
  });
});

