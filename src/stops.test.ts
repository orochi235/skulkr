import { mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { liveStops, saturateWith, setStops, stopGatesOf } from './stops.mjs';
import { stopsPatchFor } from './gatesCommand.mjs';

describe("a tenant's stop gates", () => {
  const dirs: string[] = [];
  afterEach(() => { vi.useRealTimers(); for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });
  const cfgIn = () => {
    const state = mkdtempSync(join(tmpdir(), 'skulkr-stops-'));
    dirs.push(state);
    return { state, saturate: { max: 40, minPasses: 3, stopGates: 1, stopSeen: 5, stopNextNew: 0.2, stopUnseenPerKloc: 1, stopUsdPerDefect: { times: 4 }, stopNextYield: 1, stopsOff: ['yield'] } as Record<string, unknown> };
  };

  it("reads the config's until stops.json sets one, and a running config takes a change at its next read", () => {
    vi.useFakeTimers();
    const cfg = liveStops(cfgIn());
    expect(cfg.saturate.stopNextNew).toBe(0.2);
    setStops(cfg, { stopNextNew: 0.1, stopsOff: ['seen'] });
    utimesSync(join(cfg.state, 'stops.json'), new Date(), new Date(Date.now() + 5000));
    vi.advanceTimersByTime(1500);
    expect(cfg.saturate.stopNextNew).toBe(0.1);
    expect(cfg.saturate.stopSeen).toBe(0);
    expect(stopGatesOf(cfg)).toMatchObject({ new: 0.1, seen: 5, off: ['seen'], max: 40 });
  });

  it("leaves a gate its stops.json predates as the config has it, off or on", () => {
    const cfg = cfgIn();
    cfg.saturate.stopsOff = ['yield', 'found'];
    writeFileSync(join(cfg.state, 'stops.json'), JSON.stringify({ stopsOff: ['yield'] }));
    expect(stopGatesOf(liveStops(cfg)).off).toEqual(['yield', 'found']);
    setStops(cfg, { stopsOff: ['new'] });
    expect(stopGatesOf(cfg).off).toEqual(['new']);
  });

  it('keeps the stop keys live through a copy of saturate with another key over it', () => {
    vi.useFakeTimers();
    const cfg = liveStops(cfgIn());
    const copy = saturateWith(cfg.saturate, { matcher: 'codex' });
    setStops(cfg, { max: 12 });
    utimesSync(join(cfg.state, 'stops.json'), new Date(), new Date(Date.now() + 5000));
    vi.advanceTimersByTime(1500);
    expect(copy).toMatchObject({ max: 12, matcher: 'codex', minPasses: 3 });
  });

  it("keeps two tenants that share the defaults' saturate apart", () => {
    const a = cfgIn();
    const b = { ...cfgIn(), saturate: a.saturate };
    setStops(a, { max: 12 });
    liveStops(a); liveStops(b);
    expect([a.saturate.max, b.saturate.max]).toEqual([12, 40]);
  });

  it('refuses a bad value, an unknown key, or every counted gate off, and reads past a bad value written by hand', () => {
    const cfg = cfgIn();
    expect(() => setStops(cfg, { stopNextNew: 2 })).toThrow(/share/);
    expect(() => setStops(cfg, { stopFoo: 1 })).toThrow(/no stop setting/);
    expect(() => setStops(cfg, { stopsOff: ['unseen', 'new', 'price', 'yield', 'found'] })).toThrow(/stays on/);
    writeFileSync(join(cfg.state, 'stops.json'), '{"stopGates":0,"max":12}');
    expect(stopGatesOf(cfg)).toMatchObject({ need: 1, max: 12 });
  });

  it("turns a gate flag's on or off into the list of gates off, and its value into the threshold", () => {
    expect(stopsPatchFor({ yield: 'on', new: '15%', price: '3x', seen: 'off' }, ['yield'])).toEqual({ stopsOff: ['seen'], stopNextNew: 0.15, stopUsdPerDefect: { times: 3 } });
    expect(() => stopsPatchFor({ need: 'off' }, [])).toThrow(/takes a number/);
  });

  it('reads and sets the passes every delve runs, 3 by default', () => {
    vi.useFakeTimers();
    const base = cfgIn();
    const cfg = liveStops({ ...base, saturate: { ...base.saturate, delveMin: 3 } });
    expect(stopGatesOf(cfg).perDelve).toBe(3);
    expect(stopsPatchFor({ 'per-delve': '5' }, [])).toEqual({ delveMin: 5 });
    setStops(cfg, { delveMin: 5 });
    vi.advanceTimersByTime(1500);
    expect(stopGatesOf(cfg).perDelve).toBe(5);
    expect(cfg.saturate.delveMin).toBe(5);
  });
});
