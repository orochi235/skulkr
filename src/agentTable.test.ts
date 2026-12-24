import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_ROWS, TABLE_STAGES, agentRowOf, agentTable, agentsPath, delveSourceNamesOf, machineScope, removeAgentRows, rowWith, tableFor, tableFrom, tenantAgentsPath, tenantRowsOf, withAgentRows, withState, writeAgentRow, writeDelveSources } from './agentTable.mjs';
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

  it("reads a file's rows, a partial row filled from the built-in one on its harness, its stage's before any other's", () => {
    write({ fix: { harness: 'codex', model: 'gpt-x' }, review: { model: 'sonnet' }, match: { harness: 'codex' }, delve: { sources: [{ harness: 'claude' }, { harness: 'codex', effort: 'high' }] } });
    const cfg = resolveConfig({});
    expect(agentRowOf(cfg, 'fix')).toEqual({ harness: 'codex', model: 'gpt-x', effort: null });
    expect(agentRowOf(cfg, 'review')).toEqual({ harness: 'claude', model: 'sonnet', effort: 'medium' });
    expect(agentRowOf(cfg, 'match')).toEqual({ harness: 'codex', model: 'gpt-6.2-sol', effort: null });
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

  it('is not written over where its file does not parse, which would lose its other rows', () => {
    const broken = '{ "review": { "model": "haiku" }, }';
    writeFileSync(file(), broken);
    expect(() => writeAgentRow('fix', DEFAULT_ROWS.fix)).toThrow(/agents\.json does not parse/);
    expect(() => writeDelveSources([{ harness: 'claude', model: null, effort: null }])).toThrow(/does not parse/);
    expect(() => removeAgentRows(['review'])).toThrow(/does not parse/);
    expect(readFileSync(file(), 'utf8')).toBe(broken);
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
    write({ fix: { harness: 'codex', model: null } });
    expect(() => requireAgents(resolveConfig({}))).toThrow('codex needs a model for fix in the agents table');
    write({ fix: { harness: 'codex', model: 'gpt-6.2-sol' } });
    expect(() => requireAgents(resolveConfig({}))).not.toThrow();
    expect(() => requireAgents(resolveConfig({}, { local: true, env: {} }))).toThrow('local mode runs every job on claude; the agents table names codex for fix');
  });
});

describe("a repository's own rows", () => {
  let tenantsBefore: string | undefined;
  const ownRows = (name: string, raw: unknown) => {
    mkdirSync(join(dir, 'tenants'), { recursive: true });
    writeFileSync(join(dir, 'tenants', `${name}.json`), JSON.stringify(raw));
  };
  const a = resolveConfig({ name: 'a' });
  const b = resolveConfig({ name: 'b' });

  beforeEach(() => {
    tenantsBefore = process.env.SKULKR_TENANT_AGENTS;
    process.env.SKULKR_TENANT_AGENTS = join(dir, 'tenants');
  });
  afterEach(() => {
    process.env.SKULKR_TENANT_AGENTS = tenantsBefore;
  });

  it("live in its state directory, or SKULKR_TENANT_AGENTS's file of its name, and nowhere with no config", () => {
    expect(tenantAgentsPath({ name: 'a', state: '/s/a' }, {})).toBe('/s/a/agents.json');
    expect(tenantAgentsPath({ name: 'a', state: '/s/a' }, { SKULKR_TENANT_AGENTS: '/t' })).toBe('/t/a.json');
    expect(tenantAgentsPath(undefined, {})).toBeNull();
    expect(tenantAgentsPath({ codex: {} }, { SKULKR_TENANT_AGENTS: '/t' })).toBeNull();
  });

  it("are never this machine's in a test that names no directory of its own", () => {
    expect(tenantsBefore).toContain('skulkr-no-agents-');
  });

  it("go behind a command's rows and ahead of the machine's, which go ahead of the built-in", () => {
    write({ fix: { harness: 'claude', model: 'sonnet', effort: null }, review: { harness: 'claude', model: 'sonnet', effort: null } });
    ownRows('a', { fix: { harness: 'codex', model: 'gpt-own' }, delve: { sources: [{ harness: 'claude', model: 'haiku', effort: null }] } });
    expect(agentRowOf(a, 'fix')).toEqual({ harness: 'codex', model: 'gpt-own', effort: null });
    expect(agentRowOf(a, 'review').model).toBe('sonnet');
    expect(agentRowOf(a, 'repair')).toEqual(DEFAULT_ROWS.repair);
    expect(delveSourceNamesOf(a)).toEqual(['claude']);
    expect(agentRowOf(a, 'delve').model).toBe('haiku');
    expect(agentRowOf(withAgentRows(a, { fix: { harness: 'claude', model: 'opus', effort: null } }), 'fix').model).toBe('opus');
    expect(rowWith(a, 'fold', 'codex').model).toBe('gpt-own');
  });

  it('are left out where bad, so the machine row runs', () => {
    write({ fix: { harness: 'claude', model: 'sonnet', effort: null }, delve: { sources: [{ harness: 'claude' }] } });
    ownRows('a', { fix: { model: 'two words' }, delve: { sources: [] }, review: { harness: 'claude', model: 'haiku', effort: null }, nonsense: { harness: 'claude' } });
    expect(Object.keys(tenantRowsOf(a))).toEqual(['review']);
    expect(agentRowOf(a, 'fix').model).toBe('sonnet');
    expect(delveSourceNamesOf(a)).toEqual(['claude']);
  });

  it("keep their stage from a change to the machine's table, which reaches every other stage", () => {
    ownRows('a', { fix: { ...DEFAULT_ROWS.fix } });
    writeAgentRow('fix', { harness: 'claude', model: 'haiku', effort: null });
    writeAgentRow('review', { harness: 'claude', model: 'haiku', effort: null });
    expect(agentRowOf(a, 'fix')).toEqual(DEFAULT_ROWS.fix);
    expect(agentRowOf(a, 'review').model).toBe('haiku');
  });

  it("follow the machine's table in each field they leave out, as it changes, but never a row of another harness", () => {
    ownRows('a', { fix: { harness: 'claude', effort: 'high' }, delve: { sources: [{ harness: 'claude' }, { harness: 'codex', effort: 'low' }] } });
    write({ fix: { harness: 'claude', model: 'sonnet', effort: 'low' } });
    expect(agentRowOf(a, 'fix')).toEqual({ harness: 'claude', model: 'sonnet', effort: 'high' });
    writeAgentRow('fix', { harness: 'claude', model: 'haiku' });
    expect(agentRowOf(a, 'fix')).toEqual({ harness: 'claude', model: 'haiku', effort: 'high' });
    // The machine's fix moves to codex: the repository's stays on claude, taking the first claude row there is.
    writeAgentRow('fix', { harness: 'codex', model: 'gpt-x', effort: 'max' });
    expect(agentRowOf(a, 'fix')).toEqual({ harness: 'claude', model: 'opus', effort: 'high' });
    expect(tableFor(a).delve.sources).toEqual([{ harness: 'claude', model: 'opus', effort: 'medium' }, { harness: 'codex', model: 'gpt-6.2-sol', effort: 'low' }]);
  });

  it('stay apart between two repositories in one process, and from one with none and from no config', () => {
    ownRows('a', { fix: { harness: 'claude', model: 'haiku', effort: null } });
    ownRows('b', { fix: { harness: 'claude', model: 'sonnet', effort: null } });
    for (let i = 0; i < 2; i++) expect([a, b, resolveConfig({ name: 'c' }), undefined].map((c) => agentRowOf(c, 'fix').model)).toEqual(['haiku', 'sonnet', 'opus', 'opus']);
    writeAgentRow('fix', { harness: 'claude', model: 'opus', effort: 'high' }, tenantAgentsPath(a) as string);
    expect(tableFor(a).fix.effort).toBe('high');
    expect(tableFor(b).fix.model).toBe('sonnet');
  });

  it("are passed over in the machine's scope", () => {
    ownRows('a', { fix: { harness: 'codex', model: 'gpt-own' }, delve: { sources: [{ harness: 'claude' }] } });
    const m = machineScope(a);
    expect(agentRowOf(m, 'fix')).toEqual(DEFAULT_ROWS.fix);
    expect(delveSourceNamesOf(m)).toEqual(['codex']);
    expect(rowWith(m, 'fold', 'codex').model).toBe('gpt-6.2-sol');
  });

  it("still go with a config whose runs keep their state elsewhere", () => {
    process.env.SKULKR_TENANT_AGENTS = '';
    const own = { ...a, state: join(dir, 'state') };
    writeAgentRow('scanProve', { harness: 'claude', model: 'haiku', effort: null }, join(dir, 'state', 'agents.json'));
    const moved = withState(own, join(dir, 'elsewhere'));
    expect((moved as { state: string }).state).toBe(join(dir, 'elsewhere'));
    expect(agentRowOf(moved, 'scanProve').model).toBe('haiku');
  });

  it('are cleared a stage at a time, the others kept, and clearing where there is no file writes none', () => {
    ownRows('a', { fix: { harness: 'claude', model: 'haiku' }, review: { harness: 'claude', model: 'haiku' } });
    const path = tenantAgentsPath(a) as string;
    removeAgentRows(['fix', 'match'], path);
    expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual({ review: { harness: 'claude', model: 'haiku' } });
    expect(agentRowOf(a, 'fix')).toEqual(DEFAULT_ROWS.fix);
    removeAgentRows(['fix'], tenantAgentsPath(b) as string);
    expect(existsSync(tenantAgentsPath(b) as string)).toBe(false);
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
