import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cutoffIn, levelOf, listedIn, priorityIn, servedTiersIn, setCutoff, setTier, tierIn, tierRulesOf, tiersPath } from './tiers.mjs';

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

  it('cascades a priority or a stance over the rules under it, leaving the other part', () => {
    const cfg = cfgIn();
    writeFileSync(tiersPath(cfg), JSON.stringify({ routing: '3', 'routing.tools': '1', 'routing.interactions': '1', 'routing.old': 'off', geom_1: '2', routingx: '1' }));
    const renames = { geom_1: 'geom.booleans' };
    expect(setTier(cfg, 'routing', '2', { cascade: true })).toBe(true);
    expect(JSON.parse(readFileSync(tiersPath(cfg), 'utf8'))).toEqual({ routing: '2', 'routing.old': 'off', geom_1: '2', routingx: '1' });
    expect(setTier(cfg, 'routing', 'off', { cascade: true })).toBe(true);
    expect(JSON.parse(readFileSync(tiersPath(cfg), 'utf8'))).toEqual({ routing: 'off 2', geom_1: '2', routingx: '1' });
    // A renamed subarea's rule is under its partition area.
    expect(setTier(cfg, 'geom', '4', { cascade: true, renames })).toBe(true);
    expect(JSON.parse(readFileSync(tiersPath(cfg), 'utf8'))).toEqual({ geom: '4', routing: 'off 2', routingx: '1' });
    expect(setTier(cfg, 'geom', '4', { cascade: true, renames })).toBe(false);
  });

  it('keeps an ignored area\'s priority apart from its stance', () => {
    const cfg = cfgIn();
    setTier(cfg, 'pdf', 'off');
    expect(setTier(cfg, 'pdf', '2')).toBe(true);
    let rules = tierRulesOf(cfg);
    expect([tierIn(rules, 'pdf.text'), priorityIn(rules, 'pdf.text'), listedIn(rules, 'pdf.text')]).toEqual(['off', '2', 'off 2']);
    expect(setTier(cfg, 'pdf', 'on')).toBe(true);
    expect(JSON.parse(readFileSync(tiersPath(cfg), 'utf8'))).toEqual({ pdf: '2' });
    // `on` under an ignored prefix stays, to override it; a priority alone does not take it back.
    setTier(cfg, 'pdf', 'off');
    setTier(cfg, 'pdf.text', '4');
    setTier(cfg, 'pdf.fonts', 'on');
    rules = tierRulesOf(cfg);
    expect([listedIn(rules, 'pdf.text'), tierIn(rules, 'pdf.fonts'), tierIn(rules, 'pdf.other')]).toEqual(['off 4', '2', 'off']);
    expect(Object.fromEntries(rules)).toEqual({ pdf: 'off 2', 'pdf.fonts': 'on', 'pdf.text': '4' });
  });

  it('reads the former words as priorities', () => {
    expect([levelOf('pin'), levelOf('normal'), levelOf('low'), levelOf(2), levelOf('off'), levelOf('6')]).toEqual(['1', '3', '5', '2', 'off', undefined]);
  });

  it('ignores an area past the cutoff unless its own stance takes it back, and 5 clears the cutoff', () => {
    const cfg = cfgIn();
    setTier(cfg, 'geom', '4');
    setTier(cfg, 'text', '5');
    expect(setCutoff(cfg, '3')).toBe(true);
    // Taken back once the cutoff ignores it: an `on` nothing needs is dropped.
    expect(setTier(cfg, 'text.layout', 'on')).toBe(true);
    const rules = tierRulesOf(cfg);
    expect(cutoffIn(rules)).toBe('3');
    expect(['geom.paths', 'text.shaping', 'text.layout', 'core'].map((id) => tierIn(rules, id))).toEqual(['off', 'off', '5', '3']);
    expect(servedTiersIn(rules, ['geom.paths', 'core'])).toEqual({ 'geom.paths': 'off 4', '*': '3' });
    expect(setCutoff(cfg, '3')).toBe(false);
    expect(setCutoff(cfg, '5')).toBe(true);
    expect(JSON.parse(readFileSync(tiersPath(cfg), 'utf8'))).toEqual({ geom: '4', text: '5', 'text.layout': 'on' });
    expect(tierIn(tierRulesOf(cfg), 'geom.paths')).toBe('4');
  });
});
