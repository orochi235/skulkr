import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { resolveConfig } from '../src/config.mjs';
import { withAgentRows } from '../src/agentTable.mjs';
import { brief, fill, guidedChecksOf, projectVars } from '../src/brief.mjs';

/** The variables `area.mjs` fills in each brief, beside the project's (`projectVars`). */
const FILLED: Record<string, string[]> = {
  reviewer: ['round', 'area', 'commit', 'out', 'files'],
  matcher: [],
  ledgerMatch: [],
  fixer: ['round', 'area', 'commit', 'source'],
  repair: ['round', 'area', 'attempt', 'command', 'failures', 'baseline', 'log'],
  scan: [],
  scanVerify: [],
  scanProve: [],
  conflict: ['round', 'area', 'branch', 'batch', 'paths', 'ours', 'theirs', 'command'],
};
const PROJECT = Object.keys(projectVars(resolveConfig({}), 'fixer'));
const used = (path: string) => [...readFileSync(path, 'utf8').matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]);

describe('briefs', () => {
  it('ship a default for every role, naming only variables that get filled', () => {
    const cfg = resolveConfig({});
    for (const role of Object.keys(FILLED)) {
      for (const name of used(cfg.briefPath(role))) expect([...FILLED[role], ...PROJECT]).toContain(name);
    }
  });

  it("give a scan and its verifier the reviewer's account of what counts", () => {
    const cfg = resolveConfig({});
    const text = (role: string) => readFileSync(cfg.briefPath(role), 'utf8');
    const counts = /^## What counts\n[\s\S]*?(?=^Look hardest at)/m.exec(text('reviewer'))![0].trim();
    for (const role of ['scan', 'scanVerify']) expect(text(role)).toContain(counts);
  });

  it('as weasel overrides them, name only variables that get filled', () => {
    for (const file of readdirSync(new URL('../examples/weasel/briefs/', import.meta.url))) {
      const role = file.replace(/\.md$/, '');
      for (const name of used(new URL(`../examples/weasel/briefs/${file}`, import.meta.url).pathname)) expect([...FILLED[role], ...PROJECT]).toContain(name);
    }
  });

  it("put every brief's test files on the fleet in one call under the local runner, and run them bare otherwise", () => {
    const as = (over: object, role: string) => { const cfg = resolveConfig({ name: 'p', ...over }); return fill(brief(cfg, role), projectVars(cfg, role)); };
    for (const role of ['fixer', 'repair', 'conflict', 'scanProve']) {
      expect(as({}, role)).toContain('.skulkr/in/on-fleet test 10 tests -- npm test -- <file>');
      expect(as({ runner: 'onto' }, role)).toContain('`npm test -- <file>`');
    }
    const weasel = { briefs: { fixer: new URL('../examples/weasel/briefs/fixer.md', import.meta.url).pathname } };
    expect(as(weasel, 'fixer')).toContain('`.skulkr/in/on-fleet test 10 tests -- npx vitest run --maxWorkers=1 <file> <file> …`');
  });

  it("give a guided fix's session the fixer brief's checks, on the fleet by onto where the project has one", () => {
    const fixer = new URL('../examples/weasel/briefs/fixer.md', import.meta.url).pathname;
    const plain = guidedChecksOf(resolveConfig({ runner: 'local', name: 'demo', local: { fleetChecks: false } }));
    expect(plain).toMatch(/^## Before `--land`\n\n- The test files you touched/);
    expect(plain).not.toMatch(/\{\{|on-fleet|onto do|^## Report/m);
    for (const runner of ['local', 'onto']) {
      const text = guidedChecksOf(resolveConfig({ runner, name: 'weasel', briefs: { fixer } }));
      expect(text).toMatch(/^## Before `--land`\n\nCommit first: /);
      expect(text).toContain('`onto do --kind test --task weasel-guided-tests --expect 10m --about "guided fix" -- npx vitest run --maxWorkers=1 <file> <file> …`');
      expect(text).not.toMatch(/\{\{|on-fleet|^## Report/m);
    }
  });

  it('resolve a project brief against the config file\'s directory', () => {
    const cfg = resolveConfig({ briefs: { fixer: './rules/fix.md' } }, { file: '/p/skulkr.config.mjs' });
    expect(cfg.briefPath('fixer')).toBe('/p/rules/fix.md');
  });

  it("name the role's agent's own instructions file and co-author, Claude's as they read before", () => {
    const weasel = { briefs: { fixer: new URL('../examples/weasel/briefs/fixer.md', import.meta.url).pathname } };
    const as = (cfg: any) => fill(brief(cfg, 'fixer'), projectVars(cfg, 'fixer'));
    const claude = as(resolveConfig(weasel));
    expect(claude).toContain('Root `CLAUDE.md` is already in your context');
    expect(claude).toContain('`Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`');
    const codex = as(withAgentRows(resolveConfig({ ...weasel, codex: { prices: { g: { input: 1, cachedInput: 1, output: 1 } } } }), { fix: { harness: 'codex', model: 'g', effort: null } }));
    expect(codex).toContain('Root `AGENTS.md` is already in your context');
    expect(codex).toContain('`Co-Authored-By: Codex <noreply@openai.com>`');
  });
});
