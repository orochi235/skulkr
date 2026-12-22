import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { saturateArgsOf } from './saturate.mjs';
import { scourStateDirOf } from './scourPaths.mjs';
import { cutOf, writeCut } from './scourCut.mjs';
import { cutSourcesOf, delveSourcesFor, drainDelveCut, liveDelveDrainOf, scourCutCommand } from './scourDelveCut.mjs';

const agentsWere = process.env.SKULKR_AGENTS;

const delveCutOf = (cfg: object) => cutOf(cfg, 'delve');
const writeDelveCut = (cfg: object, ids: string[]) => writeCut(cfg, 'delve', ids);

describe("the delve queue's cut", () => {
  const dirs: string[] = [];
  afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });
  const cfgIn = (delves = 2) => {
    const state = mkdtempSync(join(tmpdir(), 'skulkr-delve-cut-'));
    dirs.push(state);
    return { state, file: join(state, 'config.mjs'), saturate: { delves } };
  };

  it("hands `run --cut` and the lanes' flags to the command, which the parser keeps only by name", () => {
    const args = saturateArgsOf({ saturate: { max: 40 } }, ['run', '--cut', '--fix-runs', '3', '--delve-refill', 'off']);
    expect(args).toMatchObject({ cut: true, 'fix-runs': '3', 'delve-refill': 'off' });
  });

  it('ends at once with nothing above the cut, and lets its pid go', async () => {
    const cfg = cfgIn();
    await drainDelveCut(cfg, { root: cfg.state, say: () => {}, liveDelves: () => [], pollMs: 1 });
    expect(liveDelveDrainOf(cfg)).toBeNull();
  });

  it('puts an area back and stops when its delve dies before it starts', async () => {
    const cfg = { ...cfgIn(), file: '/nonexistent/config.mjs' };
    writeDelveCut(cfg, ['a', 'b']);
    const said: string[] = [];
    await expect(drainDelveCut(cfg, { root: cfg.state, say: (l: string) => said.push(l), liveDelves: () => [], holds: () => true, pollMs: 1 }))
      .rejects.toThrow(/died before it started/);
    expect(delveCutOf(cfg)).toEqual(['a', 'b']);
    expect(said.find((l) => l.startsWith('delve cut: started'))).toMatch(/^delve cut: started a on codex /);
    expect(said.filter((l) => l.includes('died before it started')).map((l) => l.replace(/^.*; /, ''))).toEqual(['put it back, trying again in 0s', `see ${join(scourStateDirOf(cfg), 'delve-a.log')}`]);
    expect(liveDelveDrainOf(cfg)).toBeNull();
  });

  it('passes over an area another scour holds, such as a guided fix waiting to land, leaving it in the cut', async () => {
    const cfg = { ...cfgIn(), file: '/nonexistent/config.mjs' };
    writeDelveCut(cfg, ['held', 'b']);
    mkdirSync(join(scourStateDirOf(cfg), 'held'), { recursive: true });
    writeFileSync(join(scourStateDirOf(cfg), 'held', 'lock'), JSON.stringify({ pid: process.pid, at: new Date().toISOString(), does: 'fix', guided: true }));
    const said: string[] = [];
    await expect(drainDelveCut(cfg, { root: cfg.state, say: (l: string) => said.push(l), liveDelves: () => [], holds: () => true, pollMs: 1 }))
      .rejects.toThrow(/the delve job of b died/);
    expect(said.filter((l) => l.startsWith('delve cut: started')).map((l) => l.split(' ')[3])).toEqual(['b', 'b']);
    expect(delveCutOf(cfg)).toEqual(['b', 'held']);
  });

  it('drops an area holding no files from the cut without starting it', async () => {
    const cfg = { ...cfgIn(), file: '/nonexistent/config.mjs' };
    writeDelveCut(cfg, ['a']);
    const said: string[] = [];
    await drainDelveCut(cfg, { root: cfg.state, say: (l: string) => said.push(l), liveDelves: () => [], holds: () => false, pollMs: 1 });
    expect(said).toContain('delve cut: a holds no files; dropped');
    expect(said.some((l) => l.startsWith('delve cut: started'))).toBe(false);
    expect(delveCutOf(cfg)).toEqual([]);
  });

  it('starts none past its first lanes with refills off, ending with its last', async () => {
    const cfg = { ...cfgIn(1), file: '/nonexistent/config.mjs' };
    writeDelveCut(cfg, ['a']);
    let checks = 0;
    // No lane to start in and refills off: `a` waits above the cut, and the drain ends with nothing of its own live.
    await drainDelveCut(cfg, { root: cfg.state, say: () => {}, pollMs: 1, refill: () => false, lanes: () => 0, liveDelves: () => { checks += 1; return []; } });
    expect(delveCutOf(cfg)).toEqual(['a']);
    expect(checks).toBe(1);
  });

  it('waits while every lane is taken, skipping an area another delve holds', async () => {
    const cfg = cfgIn(1);
    writeDelveCut(cfg, ['held']);
    let checks = 0;
    // The held area's delve ends on the third check; the drain then has nothing it may start but `held` itself, which
    // the test stops it before, by emptying the cut.
    await drainDelveCut(cfg, { root: cfg.state, say: () => {}, pollMs: 1, liveDelves: () => {
      checks += 1;
      if (checks === 3) writeDelveCut(cfg, []);
      return ['held'];
    } });
    expect(checks).toBeGreaterThanOrEqual(3);
  });

  it("starts an area on the sources it was cut with, else the agents table's, and forgets its own once started", async () => {
    const cfg = { ...cfgIn(), file: '/nonexistent/config.mjs' };
    writeDelveCut(cfg, ['a', 'b']);
    // A cut naming areas by hand checks them against the partition; the store under it is what the drain reads.
    writeFileSync(join(cfg.state, 'scour', 'delve-sources.json'), JSON.stringify({ a: ['codex'] }));
    expect(delveSourcesFor(cfg, 'a')).toEqual(['codex']);
    writeFileSync(join(cfg.state, 'scour', 'delve-sources.json'), JSON.stringify({ a: ['claude'] }));
    expect(delveSourcesFor(cfg, 'a')).toEqual(['claude']);
    expect(delveSourcesFor(cfg, 'b')).toEqual(['codex']);
    writeFileSync(join(cfg.state, 'agents.json'), JSON.stringify({ delve: { sources: [{ harness: 'claude' }, { harness: 'codex' }] } }));
    process.env.SKULKR_AGENTS = join(cfg.state, 'agents.json');
    try {
      expect(delveSourcesFor(cfg, 'b')).toEqual(['claude', 'codex']);
    } finally {
      process.env.SKULKR_AGENTS = agentsWere;
    }
    const said: string[] = [];
    await expect(drainDelveCut(cfg, { root: cfg.state, say: (l: string) => said.push(l), liveDelves: () => [], holds: () => true, pollMs: 1 })).rejects.toThrow();
    expect(said.find((l) => l.startsWith('delve cut: started'))).toMatch(/^delve cut: started a on claude /);
    expect(cutSourcesOf(cfg)).toEqual({});
  });

  it('refuses --sources on a cut naming no areas', () => {
    const cfg = cfgIn();
    expect(() => scourCutCommand(cfg, cfg.state, [], { sourcesGiven: true, sources: ['codex'] }, () => {})).toThrow(/names the areas/);
  });
});
