import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { setTier, tierIn, tierRulesOf, tiersPath } from './tiers.mjs';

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
    expect([...tierRulesOf(cfg)]).toEqual([['a', 'pin']]);
    writeFileSync(tiersPath(cfg), '{"a": "low", "b": "loud"}');
    expect([...tierRulesOf(cfg)]).toEqual([['a', 'low']]);
  });

  it('gives an id its longest covering prefix, at dots only', () => {
    const rules = new Map([['diagram-formats', 'low'], ['diagram-formats.mermaid', 'normal'], ['text', 'off']]);
    expect(tierIn(rules, 'diagram-formats.drawXml')).toBe('low');
    expect(tierIn(rules, 'diagram-formats.mermaid.part1')).toBe('normal');
    expect(tierIn(rules, 'text.layout')).toBe('off');
    expect(tierIn(rules, 'text-shaping')).toBe('normal');
  });

  it("covers an area's scour subareas, and a subarea's own rule beats its area's", () => {
    const rules = new Map([['apps.site', 'off'], ['text.layout_2', 'low']]);
    expect(tierIn(rules, 'apps.site_1')).toBe('off');
    expect(tierIn(rules, 'apps.siteX_1')).toBe('normal');
    expect(tierIn(rules, 'text.layout_2')).toBe('low');
    expect(tierIn(rules, 'text.layout_1')).toBe('normal');
  });

  it('sets and clears a rule, keeping normal only where it overrides a shorter prefix', () => {
    const cfg = cfgIn();
    expect(setTier(cfg, 'diagram-formats', 'low')).toBe(true);
    expect(setTier(cfg, 'diagram-formats', 'low')).toBe(false);
    expect(setTier(cfg, 'diagram-formats.mermaid', 'normal')).toBe(true);
    expect(setTier(cfg, 'pdf', 'normal')).toBe(false);
    expect(JSON.parse(readFileSync(tiersPath(cfg), 'utf8'))).toEqual({ 'diagram-formats': 'low', 'diagram-formats.mermaid': 'normal' });
    expect(setTier(cfg, 'diagram-formats', 'normal')).toBe(true);
    expect(setTier(cfg, 'diagram-formats.mermaid', 'normal')).toBe(true);
    expect([...tierRulesOf(cfg)]).toEqual([]);
    expect(() => setTier(cfg, 'a', 'loud')).toThrow(/one of pin, normal, low, off/);
  });
});
