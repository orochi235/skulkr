import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_ROWS, TABLE_STAGES, agentRowOf, agentTable, agentsPath, delveSourceNamesOf, rowWith, tableFrom, withAgentRows, writeAgentRow, writeDelveSources } from './agentTable.mjs';
import { agentFor, requireAgents } from './agent/index.mjs';
import { resolveConfig } from './config.mjs';

let dir = '';
let before: string | undefined;
const file = () => join(dir, 'agents.json');
const write = (raw: unknown) => writeFileSync(file(), JSON.stringify(raw));

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'skulkr-agents-'));
  before = process.env.SKULKR_AGENTS;
  process.env.SKULKR_AGENTS = file();
});
afterEach(() => {
  process.env.SKULKR_AGENTS = before;
  rmSync(dir, { recursive: true, force: true });
});

describe('agentsPath', () => {
  it('is SKULKR_AGENTS where set, else ~/.config/skulkr/agents.json', () => {
    expect(agentsPath({ SKULKR_AGENTS: '/x/a.json' })).toBe('/x/a.json');
    expect(agentsPath({})).toMatch(/\.config\/skulkr\/agents\.json$/);
  });
});

describe('the agents table', () => {
  it("runs every stage on the built-in row with no file: what every tenant ran on 2026-12-21", () => {
    const cfg = resolveConfig({});
    for (const s of ['review', 'fix', 'repair', 'conflict', 'scanVerify', 'scanProve', 'triage']) expect(agentRowOf(cfg, s)).toEqual({ harness: 'claude', model: 'opus', effort: 'medium' });
    for (const s of ['match', 'categorize']) expect(agentRowOf(cfg, s)).toEqual({ harness: 'claude', model: 'haiku', effort: null });
    for (const s of ['fold', 'causes']) expect(agentRowOf(cfg, s)).toEqual({ harness: 'claude', model: 'opus', effort: null });
    expect(agentRowOf(cfg, 'delve')).toEqual({ harness: 'codex', model: 'gpt-6.2-sol', effort: null });
    expect(delveSourceNamesOf()).toEqual(['codex']);
    expect(agentRowOf(cfg, 'scan').harness).toBe('lmstudio');
  });

  it("reads a file's rows, a partial row filled from the built-in one where its harness is the same", () => {
    write({ fix: { harness: 'codex', model: 'gpt-x' }, review: { model: 'sonnet' }, match: { harness: 'codex' }, delve: { sources: [{ harness: 'claude' }, { harness: 'codex', effort: 'high' }] } });
    const cfg = resolveConfig({});
    expect(agentRowOf(cfg, 'fix')).toEqual({ harness: 'codex', model: 'gpt-x', effort: null });
    expect(agentRowOf(cfg, 'review')).toEqual({ harness: 'claude', model: 'sonnet', effort: 'medium' });
    expect(agentRowOf(cfg, 'match')).toEqual({ harness: 'codex', model: null, effort: null });
    expect(agentRowOf(cfg, 'repair')).toEqual(DEFAULT_ROWS.repair);
    expect(delveSourceNamesOf()).toEqual(['claude', 'codex']);
    expect(agentTable().delve.sources[1]).toEqual({ harness: 'codex', model: 'gpt-6.2-sol', effort: 'high' });
  });

  it('falls back to the built-in row for a bad one, and to the built-in table for a bad file', () => {
    const table = tableFrom({ fix: 'codex', review: { harness: 7 }, match: { model: 'two words' }, delve: { sources: [{ harness: 'codex' }, { harness: 'codex' }] } });
    expect([table.fix, table.review, table.match]).toEqual([DEFAULT_ROWS.fix, DEFAULT_ROWS.review, DEFAULT_ROWS.match]);
    expect(table.delve.sources).toEqual(DEFAULT_ROWS.delve.sources);
    expect(tableFrom({ delve: { sources: [] } }).delve.sources).toEqual(DEFAULT_ROWS.delve.sources);
    writeFileSync(file(), '{ not json');
    expect(agentTable(file()).fix).toEqual(DEFAULT_ROWS.fix);
  });

  it('is read again at each use, so a change reaches a process already going', () => {
    const cfg = resolveConfig({});
    expect(agentFor(cfg, 'fix').name).toBe('claude');
    writeAgentRow('fix', { harness: 'codex', model: 'gpt-6.2-sol', effort: null });
    expect(agentFor(cfg, 'fix').name).toBe('codex');
    writeDelveSources([{ harness: 'claude', model: 'opus', effort: null }]);
    expect(delveSourceNamesOf()).toEqual(['claude']);
    expect(JSON.parse(readFileSync(file(), 'utf8'))).toEqual({ fix: { harness: 'codex', model: 'gpt-6.2-sol', effort: null }, delve: { sources: [{ harness: 'claude', model: 'opus', effort: null }] } });
  });

  it("puts a command's own rows in front of the table, and gives a harness named alone the first row it has", () => {
    write({ fix: { harness: 'codex', model: 'gpt-f' } });
    const cfg = resolveConfig({});
    expect(agentRowOf(withAgentRows(cfg, { fix: { harness: 'claude', model: 'sonnet', effort: null } }), 'fix').model).toBe('sonnet');
    expect(rowWith(cfg, 'fold', 'claude')).toEqual(DEFAULT_ROWS.fold);
    // Delve's sources come first in pipeline order, then fix's.
    expect(rowWith(cfg, 'fold', 'codex')).toEqual({ harness: 'codex', model: 'gpt-6.2-sol', effort: null });
    expect(rowWith(cfg, 'delve', 'claude')).toEqual(DEFAULT_ROWS.review);
    expect(rowWith(cfg, 'fold', 'gemini')).toEqual({ harness: 'gemini', model: null, effort: null });
  });

  it('lists every stage but scan, in pipeline order', () => {
    expect(TABLE_STAGES).toEqual(['delve', 'review', 'match', 'fold', 'triage', 'fix', 'repair', 'conflict', 'causes', 'categorize', 'scanVerify', 'scanProve']);
  });

  it('refuses, as a run starts, a harness no agent answers to, one the config cannot run, and codex under local mode', () => {
    write({ fix: { harness: 'gemini' } });
    expect(() => requireAgents(resolveConfig({}))).toThrow('no agent named gemini for fix jobs');
    write({ fix: { harness: 'codex', model: 'gpt-unpriced' } });
    expect(() => requireAgents(resolveConfig({}))).toThrow("codex.prices['gpt-unpriced']");
    write({ fix: { harness: 'codex' } });
    expect(() => requireAgents(resolveConfig({}))).toThrow('codex needs a model for fix in the agents table');
    write({ fix: { harness: 'codex', model: 'gpt-6.2-sol' } });
    expect(() => requireAgents(resolveConfig({}))).not.toThrow();
    expect(() => requireAgents(resolveConfig({}, { local: true, env: {} }))).toThrow('local mode runs every job on claude; the agents table names codex for fix');
  });
});

describe('the config', () => {
  it('refuses each key the agents table took, naming the table and `skulkr agents`', () => {
    for (const user of [{ agent: 'codex' }, { agents: {} }, { saturate: { matcher: 'codex' } }, { saturate: { sources: ['claude'] } }, { claude: { models: {} } }, { claude: { effort: {} } }, { codex: { models: {} } }, { codex: { effort: {} } }]) {
      expect(() => resolveConfig(user)).toThrow(/no longer config: one agents table, .*agents\.json, .*`skulkr agents`/);
    }
    expect(() => resolveConfig({ local: { override: { agent: 'claude' } } })).toThrow('`local.override.agent` is no longer config');
    expect(() => resolveConfig({ claude: { configDir: '~/x' }, codex: { prices: {} } })).not.toThrow();
  });
});
