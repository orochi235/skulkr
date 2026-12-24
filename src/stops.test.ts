import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadConfig, resolveConfig } from './config.mjs';
import { gatesArgsOf, gatesCommand, gatesPatchFor } from './gatesCommand.mjs';
import { DEFAULT_GATES, gatesFor, liveStops, saturateWith, setGates } from './stops.mjs';

describe('the gates table', () => {
  let dir = '';
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'skulkr-gates-'));
    vi.stubEnv('SKULKR_GATES', join(dir, 'machine', 'gates.json'));
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); rmSync(dir, { recursive: true, force: true }); });

  const repo = (name: string) => {
    const state = join(dir, name);
    mkdirSync(state, { recursive: true });
    return { name, state, saturate: { spotFix: 'run' } as Record<string, any> };
  };
  const own = (cfg: { state: string }) => JSON.parse(readFileSync(join(cfg.state, 'gates.json'), 'utf8'));
  const run = (cfg: any, words: string, tenants: { name: string; cfg: any }[] = []) => {
    const lines: string[] = [];
    const { words: w, ...asked } = gatesArgsOf(words.split(' ').filter(Boolean));
    const list = (gatesCommand as any)(cfg, w, asked, (l: string) => lines.push(l), { tenants });
    return { lines, list, row: (name: string) => list.rows.find((r: any) => r.row === name) };
  };

  it('runs the built-in rows with no file, seen on among them', () => {
    expect(gatesFor(repo('a'))).toEqual(DEFAULT_GATES);
    expect(DEFAULT_GATES.seen).toEqual({ on: true, at: 5 });
  });

  it("puts a repository's own rows over the machine's, whose later changes reach only the rows it does not set", () => {
    const [a, b] = [repo('a'), repo('b')];
    setGates(a, { seen: { on: false } });
    setGates(null, { seen: { at: 7 }, yield: { on: true }, max: 20 });
    expect(own(a)).toEqual({ seen: { on: false, at: 5 } });
    expect(gatesFor(a)).toMatchObject({ seen: { on: false, at: 5 }, yield: { on: true, at: 1 }, max: 20 });
    expect(gatesFor(b)).toMatchObject({ seen: { on: true, at: 7 }, yield: { on: true, at: 1 }, max: 20 });
  });

  it("keeps a row equal to the machine's as the repository's own until it is unset", () => {
    const a = repo('a');
    setGates(a, { need: 1 });
    setGates(null, { need: 2 });
    expect(gatesFor(a).need).toBe(1);
    setGates(a, {}, { unset: ['need'] });
    expect(gatesFor(a).need).toBe(2);
  });

  it('passes over a bad row written by hand, and refuses to write over a file that does not parse', () => {
    const a = repo('a');
    setGates(null, { need: 2 });
    writeFileSync(join(a.state, 'gates.json'), '{"need":0,"seen":{"at":"five"},"max":12}');
    expect(gatesFor(a)).toMatchObject({ need: 2, seen: { on: true, at: 5 }, max: 12 });
    writeFileSync(join(a.state, 'gates.json'), '{"need":');
    expect(gatesFor(a).need).toBe(2);
    expect(() => setGates(a, { max: 9 })).toThrow(/does not parse/);
  });

  it('refuses an unknown row, a bad value, or every counted gate off, in a repository the machine row reaches too', () => {
    const a = repo('a');
    expect(() => setGates(a, { stop: 1 })).toThrow(/no stop gate setting/);
    expect(() => setGates(a, { new: { at: 2 } })).toThrow(/share between 0 and 1/);
    expect(() => setGates(a, { unseen: { on: false }, price: { on: false } })).toThrow(/stays on/);
    setGates(a, { unseen: { on: false } });
    expect(() => setGates(null, { price: { on: false } }, { tenants: [{ name: 'a', cfg: a }] })).toThrow(/stays on in a$/);
    expect(gatesFor(a).price).toMatchObject({ on: true });
  });

  it("feeds a loaded config's stop keys live, through a copy too, and reads stopSeen as 0 while seen is off", () => {
    vi.useFakeTimers();
    const a = liveStops(repo('a')) as any;
    const copy = saturateWith(a.saturate, { matcher: 'codex' });
    expect(a.saturate).toMatchObject({ stopSeen: 5, stopsOff: ['new', 'yield', 'found'], max: 40, delveMin: 3, spotFix: 'run' });
    setGates(null, { yield: { on: true } });
    setGates(a, { seen: { on: false }, max: 12, perDelve: 4 });
    vi.advanceTimersByTime(1500);
    expect(copy).toMatchObject({ stopSeen: 0, stopsOff: ['new', 'found', 'seen'], max: 12, delveMin: 4, matcher: 'codex' });
  });

  it("goes by the rows of the state it was loaded with once a run moves its config's state", () => {
    vi.useFakeTimers();
    const a = liveStops(repo('a')) as any;
    setGates(a, { max: 12 });
    vi.advanceTimersByTime(1500);
    expect({ ...a, state: join(dir, 'elsewhere') }.saturate.max).toBe(12);
  });

  it('refuses a config file that sets a stop key, naming the table; the defaults are the built-in rows', async () => {
    const file = join(dir, 'skulkr.config.mjs');
    writeFileSync(file, "export default { name: 'p', saturate: { stopSeen: 3 } };\n");
    await expect(loadConfig({ config: file } as any)).rejects.toThrow(/`saturate.stopSeen` is no longer config: one gates table/);
    expect(resolveConfig({ name: 'p' }).saturate).toMatchObject({ stopSeen: 5, stopUsdPerDefect: { times: 4 }, stopsOff: ['new', 'yield', 'found'] });
  });

  it("reads a flag's on or off as the gate's switch and a number as its threshold", () => {
    expect(gatesPatchFor({ yield: 'on', new: '15%', price: '3x', 'per-delve': '5' })).toEqual({ yield: { on: true }, new: { at: 0.15 }, price: { at: { times: 3 } }, perDelve: 5 });
    expect(() => gatesPatchFor({ need: 'off' })).toThrow(/takes a number/);
  });

  it("lists the machine's table with who overrides what, and a repository's rows beside the machine's", () => {
    const a = repo('a');
    const tenants = [{ name: 'a', cfg: a }, { name: 'broken', cfg: null }];
    run(a, '--seen off');
    const machine = run(null, '--yield on', tenants);
    expect(machine.list.tenants).toEqual([{ name: 'a', rows: ['seen'] }, { name: 'broken', rows: [] }]);
    expect(machine.lines).toContainEqual(expect.stringMatching(/^seen on: .*\(a differs\)$/));
    const mine = run(a, '');
    expect(mine.row('seen')).toEqual({ row: 'seen', stored: true, on: false, at: 5, machine: { on: true, at: 5 } });
    expect(mine.row('max')).toEqual({ row: 'max', stored: false, at: 40, machine: { at: 40 } });
    expect(mine.lines).toContainEqual(expect.stringMatching(/^seen off: .*all repos: on at 5\)$/));
    expect(run(a, '--unset seen').row('seen')).toMatchObject({ stored: false, on: true });
    expect(() => run(a, '--unset seen --seen on')).toThrow(/cannot both/);
    expect(() => run(a, 'seen')).toThrow(/takes flags/);
  });
});
