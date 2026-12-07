import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { levelOf, setTier, tierIn, tierRulesOf, tiersPath } from './tiers.mjs';

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
const cfgIn = () => {
  const state = mkdtempSync(join(tmpdir(), 'skulkr-tiers-'));
  dirs.push(state);
  return { state };
};

describe('tiers', () => {
  it('reads no rules from a missing or garbled file, and pins.json as pins', () => {
    const cfg = cfgIn();
    expect([...tierRulesOf(cfg)]).toEqual([]);
    writeFileSync(tiersPath(cfg), '{"a": ');
    writeFileSync(join(cfg.state, 'pins.json'), '["a", 3]');
    expect([...tierRulesOf(cfg)]).toEqual([['a', '1']]);
    writeFileSync(tiersPath(cfg), '{"a": "low", "b": "loud", "c": "2", "d": 4, "e": "off"}');
    expect([...tierRulesOf(cfg)]).toEqual([['a', '5'], ['c', '2'], ['d', '4'], ['e', 'off']]);
  });

  it('gives an id its longest covering prefix, at dots only', () => {
    const rules = new Map([['diagram-formats', '5'], ['diagram-formats.mermaid', '3'], ['text', 'off']]);
    expect(tierIn(rules, 'diagram-formats.drawXml')).toBe('5');
    expect(tierIn(rules, 'diagram-formats.mermaid.part1')).toBe('3');
    expect(tierIn(rules, 'text.layout')).toBe('off');
    expect(tierIn(rules, 'text-shaping')).toBe('3');
  });

  it("covers an area's scour subareas, and a subarea's own rule beats its area's", () => {
    const rules = new Map([['apps.site', 'off'], ['text.layout_2', '5']]);
    expect(tierIn(rules, 'apps.site_1')).toBe('off');
    expect(tierIn(rules, 'apps.siteX_1')).toBe('3');
    expect(tierIn(rules, 'text.layout_2')).toBe('5');
    expect(tierIn(rules, 'text.layout_1')).toBe('3');
  });

  it('sets and clears a rule, keeping the default only where it overrides a shorter prefix', () => {
    const cfg = cfgIn();
    expect(setTier(cfg, 'diagram-formats', 'low')).toBe(true);
    expect(setTier(cfg, 'diagram-formats', 'low')).toBe(false);
    expect(setTier(cfg, 'diagram-formats.mermaid', 'normal')).toBe(true);
    expect(setTier(cfg, 'pdf', 'normal')).toBe(false);
    expect(JSON.parse(readFileSync(tiersPath(cfg), 'utf8'))).toEqual({ 'diagram-formats': '5', 'diagram-formats.mermaid': '3' });
    expect(setTier(cfg, 'diagram-formats', '5')).toBe(false);
    expect(setTier(cfg, 'diagram-formats', 'normal')).toBe(true);
    expect(setTier(cfg, 'diagram-formats.mermaid', 'normal')).toBe(true);
    expect([...tierRulesOf(cfg)]).toEqual([]);
    expect(() => setTier(cfg, 'a', 'loud')).toThrow(/one of 1, 2, 3, 4, 5, off/);
  });

  it('cascades a rule over the rules under it, keeping an ignored one unless it too is off', () => {
    const cfg = cfgIn();
    writeFileSync(tiersPath(cfg), JSON.stringify({ routing: '3', 'routing.tools': '1', 'routing.interactions': '1', 'routing.old': 'off', geom_1: '2', routingx: '1' }));
    const renames = { geom_1: 'geom.booleans' };
    expect(setTier(cfg, 'routing', '2', { cascade: true })).toBe(true);
    expect(JSON.parse(readFileSync(tiersPath(cfg), 'utf8'))).toEqual({ routing: '2', 'routing.old': 'off', geom_1: '2', routingx: '1' });
    expect(setTier(cfg, 'routing', 'off', { cascade: true })).toBe(true);
    expect(JSON.parse(readFileSync(tiersPath(cfg), 'utf8'))).toEqual({ routing: 'off', geom_1: '2', routingx: '1' });
    // A renamed subarea's rule is under its partition area.
    expect(setTier(cfg, 'geom', '4', { cascade: true, renames })).toBe(true);
    expect(JSON.parse(readFileSync(tiersPath(cfg), 'utf8'))).toEqual({ geom: '4', routing: 'off', routingx: '1' });
    expect(setTier(cfg, 'geom', '4', { cascade: true, renames })).toBe(false);
  });

  it('reads the former words as priorities', () => {
    expect([levelOf('pin'), levelOf('normal'), levelOf('low'), levelOf(2), levelOf('off'), levelOf('6')]).toEqual(['1', '3', '5', '2', 'off', undefined]);
  });
});
