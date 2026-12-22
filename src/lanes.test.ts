import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { lanesOf, setLanes } from './lanes.mjs';
import { lanesCommand } from './lanesCommand.mjs';
import { saturateArgsOf } from './saturate.mjs';

describe("the drains' lanes", () => {
  const dirs: string[] = [];
  afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });
  const cfgIn = () => {
    const state = mkdtempSync(join(tmpdir(), 'skulkr-lanes-'));
    dirs.push(state);
    return { state, saturate: { delves: 2, fixLanes: 3 } };
  };

  it("reads the config's until limits.json names them, then those, keeping limits.json's other keys but the sources it once held", () => {
    const cfg = cfgIn();
    expect(lanesOf(cfg)).toEqual({ delves: 2, fixRuns: 3, triage: 1, delveRefill: true, fixRefill: true });
    writeFileSync(join(cfg.state, 'limits.json'), '{"fix":18,"delveSources":["claude"]}');
    expect(lanesOf(cfg)).toEqual({ delves: 2, fixRuns: 3, triage: 1, delveRefill: true, fixRefill: true });
    setLanes(cfg, { delves: 4, fixRefill: false });
    expect(lanesOf(cfg)).toEqual({ delves: 4, fixRuns: 3, triage: 1, delveRefill: true, fixRefill: false });
    expect(JSON.parse(readFileSync(join(cfg.state, 'limits.json'), 'utf8'))).toEqual({ fix: 18, delves: 4, fixRefill: false });
  });

  it("runs the triage queue's lanes from the config until limits.json names them", () => {
    const cfg = cfgIn();
    expect(lanesOf({ ...cfg, saturate: { ...cfg.saturate, triageLanes: 2 } }).triage).toBe(2);
    setLanes(cfg, { triage: 3 });
    expect(lanesOf(cfg).triage).toBe(3);
  });

  it('sets every lane its flag names, as `skulkr scour lanes` reads the flags', () => {
    const base = cfgIn();
    const cfg = { ...base, saturate: { ...base.saturate, max: 40 } };
    const args = saturateArgsOf(cfg, ['lanes', '--delves', '2', '--fix-runs', '4', '--triage', '3']);
    lanesCommand(cfg, [], args, () => {});
    expect(lanesOf(cfg)).toMatchObject({ delves: 2, fixRuns: 4, triage: 3 });
  });

  it('runs at least one, as a cap of 0 written before the drains read it asks', () => {
    const cfg = cfgIn();
    writeFileSync(join(cfg.state, 'limits.json'), '{"delves":0,"fixRuns":"x"}');
    expect(lanesOf(cfg)).toMatchObject({ delves: 1, fixRuns: 3 });
  });

  it('refuses an unknown key, a count under one, or a flag that is no boolean', () => {
    const cfg = cfgIn();
    expect(() => setLanes(cfg, { fix: 2 })).toThrow(/no lane setting/);
    expect(() => setLanes(cfg, { delves: 0 })).toThrow(/whole number from 1/);
    expect(() => setLanes(cfg, { delveRefill: 'yes' })).toThrow(/on or off/);
    expect(() => setLanes(cfg, { delveSources: ['codex'] })).toThrow(/no lane setting "delveSources"/);
  });

  it("sends --delve-sources to the agents table, whose delve sources the lanes no longer hold", () => {
    const base = cfgIn();
    const cfg = { ...base, saturate: { ...base.saturate, max: 40 } };
    expect(() => lanesCommand(cfg, [], saturateArgsOf(cfg, ['lanes', '--delve-sources', 'claude']), () => {})).toThrow('`skulkr agents sources');
    const said: string[] = [];
    lanesCommand(cfg, [], saturateArgsOf(cfg, ['lanes']), (l: string) => said.push(l));
    expect(said[0]).toBe("delves at once: 2, the next started as one ends, reviewing with codex (the agents table's)");
  });
});
