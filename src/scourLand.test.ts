import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { writeLedger } from './ledger.mjs';
import { scourFix } from './scourFix.mjs';
import { commitFixRecord, landPreflightFor, restoreBranch, riderLandedIn, scourCfgOf } from './scourLand.mjs';
import { gitIn } from './batch.mjs';
import { fixingRunner, project, scratch } from './scourTestKit.ts';

let fleetWas: string | undefined;
beforeEach(() => {
  fleetWas = process.env.SKULKR_FLEET;
  process.env.SKULKR_FLEET = scratch();
});
afterEach(() => {
  if (fleetWas === undefined) delete process.env.SKULKR_FLEET;
  else process.env.SKULKR_FLEET = fleetWas;
});

/** A project whose `src` ledger holds nine defects on one file, so triage makes two batches, and a gate of `gate`. */
const fixable = (gate: string[]) => {
  const p = project();
  Object.assign(p.cfg.gate, { command: gate, cwd: 'root' });
  p.cfg.git.push = false;
  const defect = (k: number) => ({ id: `D${k}`, claim: `claim ${k}`, where: `src/f.ts:${k}`, sightings: [1] });
  writeLedger(p.cfg, { area: 'src', commit: p.git('rev-parse', 'main'), files: ['src/f.ts'], occasions: Array.from({ length: 10 }, () => ({})), defects: Array.from({ length: 17 }, (_, k) => defect(k + 1)) });
  return p;
};

describe('landing a scour fix run', () => {
  it('names its branches and batches for scour, leaving the rounds\' names as they were', () => {
    const { cfg } = project();
    const scour = scourCfgOf(cfg);
    expect(scour.names.batch('2026-11-27', 12)).toBe('batch/2026-11-27-scour12');
    expect(scour.names.idOf('scour12-src-b2')).toBe('src-b2');
    expect(scour.names.area(12, 'src-b2')).toBe('scour12-src-b2');
    expect(cfg.names.area(12, 'src')).toBe('audit12-src');
  });

  it('lands the area\'s newest branch on main with its record, and deletes the branches main now holds', async () => {
    const { root, cfg, git } = fixable(['true']);
    const said: string[] = [];
    const record = await scourFix(cfg, fixingRunner().runner, root, 'src', {}, (l: string) => said.push(l));
    expect(record.landing).toMatch(/^main fast-forwarded/);
    expect(git('show', 'main:src/b1.ts')).toContain('b1');
    expect(git('show', 'main:src/b2.ts')).toContain('b2');
    expect(git('show', 'main:.skulkr/scour/fix-1/record.json')).toContain('"area": "src"');
    // The ledger lands with its fixes, so the registry holds its defects to close.
    expect(git('ls-tree', '-r', '--name-only', 'main', '.skulkr/scour/src')).toContain('ledger.json');
    expect(git('branch', '--list', 'scour1-*')).toBe('');
    expect(said.some((l) => l.startsWith('land: scour1-src-b2, 2 commits from fix runs 1'))).toBe(true);
    expect(existsSync(join(cfg.state, 'left-out.json'))).toBe(false);
  });

  it('leaves main and the branch alone when the gate is red, and with --ready', async () => {
    const red = fixable(['false']);
    const before = red.git('rev-parse', 'main');
    const record = await scourFix(red.cfg, fixingRunner().runner, red.root, 'src', {}, () => {});
    expect(record.landing).not.toMatch(/fast-forwarded/);
    expect(red.git('rev-parse', 'main')).toBe(before);
    expect(red.git('branch', '--list', 'scour1-src-b2')).toContain('scour1-src-b2');

    // --land lands the kept branch once the gate is green, as the same run, without fixing anything.
    red.cfg.gate.command = ['true'];
    const said: string[] = [];
    const relanded = await scourFix(red.cfg, fixingRunner().runner, red.root, 'src', { land: true }, (l: string) => said.push(l));
    expect(relanded.run).toBe(1);
    expect(relanded.areas[0].batches).toHaveLength(2);
    expect(relanded.relanded).toBeTruthy();
    expect(relanded.landing).toMatch(/^main fast-forwarded/);
    expect(red.git('show', 'main:src/b2.ts')).toContain('b2');
    expect(red.git('branch', '--list', 'scour1-*')).toBe('');
    expect(existsSync(join(red.cfg.state, 'scour', 'fix-2'))).toBe(false);
    expect(said.some((l) => l.includes('landing only'))).toBe(true);
    await expect(scourFix(red.cfg, fixingRunner().runner, red.root, 'src', { land: true }, () => {})).rejects.toThrow(/no unlanded fix branch/);

    const ready = fixable(['true']);
    const was = ready.git('rev-parse', 'main');
    const kept = await scourFix(ready.cfg, fixingRunner().runner, ready.root, 'src', { ready: true }, () => {});
    expect(kept.ready).toBe('scour1-src-b2');
    expect(ready.git('rev-parse', 'main')).toBe(was);
  }, 15_000);

  /** The stages run 1's record held as each line was said, each once, and the one it ended with. */
  const stagesOf = async (gate: string[]) => {
    const { root, cfg } = fixable(gate);
    cfg.saturate.relands = 0;
    const stageNow = () => { try { return JSON.parse(readFileSync(join(cfg.state, 'scour', 'fix-1', 'record.json'), 'utf8')).stage; } catch { return undefined; } };
    const seen: string[] = [];
    const note = () => { const s = stageNow(); if (s && s !== seen.at(-1)) seen.push(s); };
    await scourFix(cfg, fixingRunner().runner, root, 'src', {}, note);
    note();
    return seen;
  };

  it("a landing's stage follows its record", async () => {
    expect(await stagesOf(['true'])).toEqual(['combining', 'gate', 'merging', 'landed']);
  }, 15_000);

  it('a landing that goes red ends its run', async () => {
    expect(await stagesOf(['false'])).toEqual(['combining', 'gate', 'ended']);
  }, 15_000);

  it("--land starts its landing over a dead landing's stage", async () => {
    const { root, cfg } = fixable(['false']);
    cfg.saturate.relands = 0;
    await scourFix(cfg, fixingRunner().runner, root, 'src', {}, () => {});
    const path = join(cfg.state, 'scour', 'fix-1', 'record.json');
    const stale = '2026-01-01T00:00:00.000Z';
    writeFileSync(path, JSON.stringify({ ...JSON.parse(readFileSync(path, 'utf8')), stage: 'combining', landingSince: stale }));
    cfg.gate.command = ['true'];
    const seen: { stage: string, since: string }[] = [];
    await scourFix(cfg, fixingRunner().runner, root, 'src', { land: true }, () => {
      const { stage, landingSince } = JSON.parse(readFileSync(path, 'utf8'));
      if (stage !== seen.at(-1)?.stage) seen.push({ stage, since: landingSince });
    });
    expect(seen[0].stage).toBe('verifying');
    expect(seen[0].since).not.toBe(stale);
    expect(JSON.parse(readFileSync(path, 'utf8')).stage).toBe('landed');
  }, 15_000);
});

describe('landPreflightFor', () => {
  const cfg = { saturate: { landPreflight: false } };
  const guided = (verify: object | null) => ({ guided: true, area: 'x', batches: [{ n: 1, guided: true, branch: 'b', verify }] });
  const runs = [{ n: 3, record: { batches: [] } }, { n: 4, record: guided(null) }, { n: 5, record: guided({ ok: true }) }];

  it("takes the preflight for a lane carrying a guided run whose commits no verify passed, else the config's", () => {
    expect(landPreflightFor(cfg, [{ carried: [3] }], runs)).toBe(false);
    expect(landPreflightFor(cfg, [{ carried: [3] }, { carried: [4] }], runs)).toBe(true);
    expect(landPreflightFor(cfg, [{ carried: [3] }, { carried: [5] }], runs)).toBe(false);
    expect(landPreflightFor({ saturate: { landPreflight: true } }, [{ carried: [3] }], runs)).toBe(true);
  });
});

describe('commitFixRecord', () => {
  it('records a fix reverted on the branch it lands as not fixed, in the commit and in the run\'s own record', () => {
    const { root, cfg, git } = fixable(['true']);
    const commit = (...args: string[]) => git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', ...args);
    git('checkout', '-q', '-b', 'scour1-src-b1');
    writeFileSync(join(root, 'src', 'f.ts'), 'export const f = 2;\n');
    git('add', 'src/f.ts');
    commit('-m', 'fix one\n\nDefect: D1');
    const fixed = git('rev-parse', 'HEAD');
    writeFileSync(join(root, 'src', 'g.ts'), 'export const g = 1;\n');
    git('add', 'src/g.ts');
    commit('-m', 'fix two\n\nDefect: D2');
    const kept = git('rev-parse', 'HEAD');
    git('-c', 'user.name=t', '-c', 'user.email=t@t', 'revert', '--no-edit', fixed);
    const dir = join(cfg.state, 'scour', 'fix-1');
    mkdirSync(dir, { recursive: true });
    const verdict = (id: string, sha: string) => ({ id, verdict: 'fixed', line: `[${id}] (scour): fixed ${sha.slice(0, 10)} (guided)`, sha: sha.slice(0, 10) });
    writeFileSync(join(dir, 'record.json'), JSON.stringify({ run: 1, area: 'src', batches: [{ n: 1, verdicts: [verdict('D1', fixed), verdict('D2', kept)] }] }));
    commitFixRecord(cfg, root, { runs: [{ n: 1, dir }], areas: ['src'] });
    const committed = JSON.parse(git('show', 'HEAD:.skulkr/scour/fix-1/record.json'));
    expect(committed.batches[0].verdicts.map((v: { verdict: string }) => v.verdict)).toEqual(['not fixed', 'fixed']);
    expect(JSON.parse(readFileSync(join(dir, 'record.json'), 'utf8'))).toEqual(committed);
  });
});

describe('restoreBranch', () => {
  it("keeps a rider's branch a capstone repair rebuilt with a fix added, and puts back one moved elsewhere or deleted", () => {
    const { root, git } = project();
    const commit = (file: string, msg: string) => { writeFileSync(join(root, 'src', file), `${msg}\n`); git('add', '.'); git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', msg); return git('rev-parse', 'HEAD'); };
    git('checkout', '-qb', 'fix');
    const tip = commit('a.ts', 'fix a');
    // A repair rebuilds the branch from main: the same change, rewritten, and the repair's commit after it.
    git('checkout', '-qB', 'fix', 'main');
    commit('a.ts', 'fix a');
    const repaired = commit('b.ts', 'repair b');
    git('checkout', '-q', 'main');
    restoreBranch(gitIn(root), 'fix', tip);
    expect(git('rev-parse', 'fix')).toBe(repaired);
    git('branch', '-f', 'fix', 'main');
    restoreBranch(gitIn(root), 'fix', tip);
    expect(git('rev-parse', 'fix')).toBe(tip);
    git('branch', '-D', 'fix');
    restoreBranch(gitIn(root), 'fix', tip);
    expect(git('rev-parse', 'fix')).toBe(tip);
  });
});

describe('riderLandedIn', () => {
  it("reads a rider landed when main holds its branch as a capstone repair rebuilt it, though not its old tip", () => {
    const { root, git } = project();
    const commit = (file: string, msg: string) => { writeFileSync(join(root, 'src', file), `${msg}\n`); git('add', '.'); git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', msg); return git('rev-parse', 'HEAD'); };
    git('checkout', '-qb', 'fix');
    const tip = commit('a.ts', 'fix a');
    git('checkout', '-qB', 'fix', 'main');
    commit('a.ts', 'fix a, rewritten');
    const repaired = commit('b.ts', 'repair b');
    git('checkout', '-q', 'main');
    expect(riderLandedIn(gitIn(root), { branch: 'fix', tip }, git('rev-parse', 'main'))).toBe(false);
    git('merge', '-q', '--ff-only', repaired);
    expect(riderLandedIn(gitIn(root), { branch: 'fix', tip }, git('rev-parse', 'main'))).toBe(true);
  });
});
