import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { agentsCommand } from './agentsCommand.mjs';
import { resolveConfig } from './config.mjs';

let dir = '';
let before: string | undefined;
const file = () => join(dir, 'agents.json');
const stored = () => JSON.parse(readFileSync(file(), 'utf8'));
const run = (...args: string[]) => {
  const lines: string[] = [];
  agentsCommand(resolveConfig({}), args, (l: string) => lines.push(l));
  return lines;
};

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'skulkr-agents-cmd-'));
  before = process.env.SKULKR_AGENTS;
  process.env.SKULKR_AGENTS = file();
});
afterEach(() => {
  process.env.SKULKR_AGENTS = before;
  rmSync(dir, { recursive: true, force: true });
});

describe('skulkr agents', () => {
  it('lists every stage in pipeline order, marking those the file leaves built in, and writes nothing', () => {
    const lines = run();
    expect(lines[0]).toContain(file());
    expect(lines.slice(1, -2).map((l) => l.split(/\s+/)[0])).toEqual(['delve', 'review', 'match', 'fold', 'triage', 'fix', 'repair', 'conflict', 'causes', 'categorize', 'scanVerify', 'scanProve']);
    expect(lines[2]).toMatch(/^review\s+claude\s+opus\s+medium\s+\*$/);
    expect(existsSync(file())).toBe(false);
    const json = JSON.parse(run('--json')[0]);
    expect(json.harnesses).toEqual(['claude', 'codex']);
    expect(json.rows[0]).toEqual({ stage: 'delve', kind: 'review', stored: false, sources: [{ harness: 'codex', model: 'gpt-6.2-sol', effort: null }] });
    expect(json.rows[1]).toEqual({ stage: 'review', kind: 'review', stored: false, harness: 'claude', model: 'opus', effort: 'medium' });
    expect(json.defaults.fold).toEqual({ harness: 'claude', model: 'opus', effort: null });
  });

  it("sets a stage's row, a changed harness taking the first row it has unless its model is named", () => {
    run('set', 'fix', '--harness', 'codex');
    expect(stored().fix).toEqual({ harness: 'codex', model: 'gpt-6.2-sol', effort: null });
    run('set', 'fix', '--effort', 'high');
    expect(stored().fix).toEqual({ harness: 'codex', model: 'gpt-6.2-sol', effort: 'high' });
    run('set', 'review', '--model', 'sonnet', '--effort', 'none');
    expect(stored().review).toEqual({ harness: 'claude', model: 'sonnet', effort: null });
    const json = JSON.parse(run('set', 'match', '--model', 'sonnet', '--json')[0]);
    expect(json.rows.find((r: { stage: string }) => r.stage === 'match')).toMatchObject({ stored: true, model: 'sonnet' });
  });

  it("sets delve's sources, keeping each one's settings, and a source's own with set delve", () => {
    run('sources', 'claude', 'codex');
    expect(stored().delve.sources).toEqual([{ harness: 'claude', model: 'opus', effort: 'medium' }, { harness: 'codex' }]);
    run('set', 'delve', '--harness', 'codex', '--effort', 'low');
    run('sources', 'codex');
    expect(stored().delve.sources).toEqual([{ harness: 'codex', effort: 'low' }]);
    run('set', 'delve', '--model', 'gpt-6.2-sol', '--effort', 'none');
    expect(stored().delve.sources).toEqual([{ harness: 'codex', model: 'gpt-6.2-sol', effort: null }]);
  });

  it('refuses scan, an unknown stage or harness, one the stage cannot run, and a bare set', () => {
    expect(() => run('set', 'scan', '--harness', 'claude')).toThrow('scan runs on LM Studio');
    expect(() => run('set', 'reviewer', '--harness', 'claude')).toThrow('no stage reviewer in the agents table');
    expect(() => run('set', 'fix', '--harness', 'gemini')).toThrow('no harness gemini; there are claude, codex');
    expect(() => run('set', 'fix', '--harness', 'codex', '--model', 'gpt-unpriced')).toThrow("codex.prices['gpt-unpriced']");
    expect(() => run('set', 'fix', '--harness', 'codex', '--model', 'none')).toThrow('codex needs a model for fix');
    expect(() => run('sources', 'codex', 'codex')).toThrow('a delve source once');
    expect(() => run('sources', 'lmstudio')).toThrow('no harness lmstudio');
    expect(() => run('set', 'fix')).toThrow('usage: skulkr agents');
    expect(() => run('set', 'fix', '--size', '3')).toThrow('unknown flag --size');
    expect(() => run('sources', 'claude', 'codex')).not.toThrow();
    expect(() => run('set', 'delve', '--effort', 'high')).toThrow('name the one to set with --harness');
    run('sources', 'codex');
    expect(() => run('set', 'delve', '--harness', 'claude', '--model', 'opus')).toThrow("claude is not one of delve's sources (codex)");
    expect(existsSync(file())).toBe(true);
  });

  it('runs from the command line with no project config', () => {
    const out = execFileSync('node', [join(__dirname, '..', 'bin', 'skulkr.mjs'), 'agents', 'set', 'categorize', '--model', 'sonnet', '--json'], { cwd: dir, encoding: 'utf8', timeout: 10_000, env: { ...process.env, SKULKR_AGENTS: file(), SKULKR_CONFIG: '' } });
    expect(JSON.parse(out).rows.find((r: { stage: string }) => r.stage === 'categorize').model).toBe('sonnet');
    expect(stored().categorize).toEqual({ harness: 'claude', model: 'sonnet' });
  });

  it('clears rows with unset, back to built in', () => {
    run('set', 'fix', '--model', 'sonnet');
    run('set', 'review', '--model', 'sonnet');
    const json = JSON.parse(run('unset', 'fix', 'match', '--json')[0]);
    expect(stored()).toEqual({ review: { harness: 'claude', model: 'sonnet' } });
    expect(json.rows.find((r: { stage: string }) => r.stage === 'fix')).toMatchObject({ stored: false, model: 'opus' });
    expect(() => run('unset')).toThrow('usage: skulkr agents');
    expect(() => run('unset', 'fix', '--model', 'opus')).toThrow('usage: skulkr agents');
    expect(() => run('unset', 'reviewer')).toThrow('no stage reviewer in the agents table');
  });
});

describe('skulkr agents --tenant', () => {
  type Row = { stage: string; stored: boolean; model: string | null; machine: unknown; sources?: unknown };
  let tenantsBefore: string | undefined;
  const own = () => JSON.parse(readFileSync(join(dir, 'tenants', 'proj.json'), 'utf8'));
  const cfg = resolveConfig({ name: 'proj', codex: { prices: { 'gpt-own': { input: 1, cachedInput: 0.1, output: 4 } } } });
  const runIn = (tenant: string | null, ...args: string[]) => {
    const lines: string[] = [];
    agentsCommand(cfg, args, (l: string) => lines.push(l), { tenant, tenants: [{ name: 'proj', cfg }, { name: 'broken', cfg: null }] });
    return lines;
  };
  const rowIn = (json: { rows: Row[] }, stage: string) => json.rows.find((r) => r.stage === stage) as Row;

  beforeEach(() => {
    tenantsBefore = process.env.SKULKR_TENANT_AGENTS;
    process.env.SKULKR_TENANT_AGENTS = join(dir, 'tenants');
  });
  afterEach(() => {
    process.env.SKULKR_TENANT_AGENTS = tenantsBefore;
  });

  it("writes the fields set to the repository's file, and leaves the machine's alone", () => {
    run('set', 'fix', '--model', 'sonnet');
    runIn('proj', 'set', 'fix', '--effort', 'high');
    expect(own()).toEqual({ fix: { harness: 'claude', effort: 'high' } });
    runIn('proj', 'set', 'fix', '--effort', 'low');
    expect(own().fix).toEqual({ harness: 'claude', effort: 'low' });
    runIn('proj', 'sources', 'claude', 'codex');
    runIn('proj', 'set', 'delve', '--harness', 'codex', '--effort', 'high');
    expect(own().delve.sources.map((s: { harness: string; effort: string }) => [s.harness, s.effort])).toEqual([['claude', 'medium'], ['codex', 'high']]);
    expect(stored()).toEqual({ fix: { harness: 'claude', model: 'sonnet' } });
  });

  it("without a tenant reads and writes the machine's table, whatever the config's repository sets", () => {
    runIn('proj', 'set', 'fix', '--model', 'haiku');
    const json = JSON.parse(runIn(null, 'set', 'fix', '--effort', 'high', '--json')[0]);
    expect(stored().fix).toEqual({ harness: 'claude', effort: 'high' });
    expect(own().fix.model).toBe('haiku');
    expect(rowIn(json, 'fix').model).toBe('opus');
  });

  it("refuses what the repository's own config cannot run", () => {
    expect(() => runIn('proj', 'set', 'fix', '--harness', 'codex', '--model', 'gpt-6.9')).toThrow("codex.prices['gpt-6.9']");
    runIn('proj', 'set', 'fix', '--harness', 'codex', '--model', 'gpt-own');
    expect(own().fix).toEqual({ harness: 'codex', model: 'gpt-own', effort: null });
  });

  it('clears an override with unset, back to the machine row', () => {
    run('set', 'fix', '--model', 'sonnet');
    runIn('proj', 'set', 'fix', '--model', 'haiku');
    const json = JSON.parse(runIn('proj', 'unset', 'fix', '--json')[0]);
    expect(own()).toEqual({});
    expect(rowIn(json, 'fix')).toMatchObject({ stored: false, model: 'sonnet' });
    expect(stored().fix.model).toBe('sonnet');
  });

  it("hands one field back with inherit, the others kept, and the row with its last", () => {
    run('set', 'fix', '--model', 'sonnet');
    runIn('proj', 'set', 'fix', '--model', 'haiku', '--effort', 'high');
    const json = JSON.parse(runIn('proj', 'set', 'fix', '--model', 'inherit', '--json')[0]);
    expect(own().fix).toEqual({ harness: 'claude', effort: 'high' });
    expect(rowIn(json, 'fix')).toMatchObject({ model: 'sonnet', effort: 'high', set: ['harness', 'effort'], inherits: { model: 'sonnet', effort: 'medium' } });
    run('set', 'fix', '--model', 'opus');
    expect(rowIn(JSON.parse(runIn('proj', '--json')[0]), 'fix')).toMatchObject({ model: 'opus', effort: 'high' });
    runIn('proj', 'set', 'fix', '--effort', 'inherit');
    expect(own()).toEqual({});
    // A harness picked by name stays, though it is the machine's too.
    runIn('proj', 'set', 'fix', '--harness', 'claude');
    expect(own()).toEqual({ fix: { harness: 'claude' } });
    expect(() => runIn('proj', 'set', 'fix', '--harness', 'inherit')).toThrow('skulkr agents unset fix');
  });

  it("hands a delve source's field back, and the whole list with its last where the harnesses are the machine's", () => {
    runIn('proj', 'set', 'delve', '--effort', 'high');
    expect(own().delve).toEqual({ sources: [{ harness: 'codex', effort: 'high' }] });
    const json = JSON.parse(runIn('proj', '--json')[0]);
    expect(rowIn(json, 'delve').sources).toEqual([{ harness: 'codex', model: 'gpt-6.2-sol', effort: 'high', set: ['harness', 'effort'], inherits: { model: 'gpt-6.2-sol', effort: null } }]);
    runIn('proj', 'set', 'delve', '--effort', 'inherit');
    expect(own()).toEqual({});
    runIn('proj', 'sources', 'claude', 'codex');
    runIn('proj', 'set', 'delve', '--harness', 'codex', '--effort', 'high');
    runIn('proj', 'set', 'delve', '--harness', 'codex', '--effort', 'inherit');
    expect(own().delve.sources.map((s: { harness: string }) => s.harness)).toEqual(['claude', 'codex']);
  });

  it("gives each row with the machine's in a repository's JSON, and who overrides what in the machine's", () => {
    runIn('proj', 'set', 'fix', '--model', 'haiku');
    runIn('proj', 'sources', 'claude');
    const json = JSON.parse(runIn('proj', '--json')[0]);
    expect(json.tenant).toBe('proj');
    expect(json.path).toBe(join(dir, 'tenants', 'proj.json'));
    expect(json.tenants).toBeUndefined();
    expect(rowIn(json, 'fix')).toMatchObject({ stored: true, model: 'haiku', machine: { harness: 'claude', model: 'opus', effort: 'medium' } });
    expect(rowIn(json, 'review')).toMatchObject({ stored: false, model: 'opus', machine: { model: 'opus' } });
    expect(rowIn(json, 'delve')).toMatchObject({ stored: true, sources: [{ harness: 'claude' }], machine: { sources: [{ harness: 'codex' }] } });
    const machine = JSON.parse(runIn(null, '--json')[0]);
    expect(machine.tenant).toBeUndefined();
    expect(machine.tenants).toEqual([{ name: 'proj', stages: ['delve', 'fix'], account: null }, { name: 'broken', stages: [], account: null }]);
    expect(rowIn(machine, 'fix').machine).toBeUndefined();
  });

  it("marks the repository's own rows with the machine's beside them, and in the machine's who differs", () => {
    runIn('proj', 'set', 'fix', '--model', 'haiku');
    const lines = runIn('proj');
    expect(lines[0]).toContain(join(dir, 'tenants', 'proj.json'));
    expect(lines.find((l) => l.startsWith('fix'))).toMatch(/^fix\s+claude\s+haiku\s+medium\s+proj's own harness, model \(all repos: claude opus medium\)$/);
    expect(lines.find((l) => l.startsWith('review'))).toMatch(/medium$/);
    expect(runIn(null).find((l) => l.startsWith('fix'))).toMatch(/\* \(proj differs\)$/);
  });

  it('refuses a --tenant naming nobody, which would otherwise set the machine table', () => {
    const bin = join(__dirname, '..', 'bin', 'skulkr.mjs');
    const run = () => execFileSync('node', [bin, 'agents', 'set', 'fix', '--model', 'haiku', '--tenant'], { cwd: dir, encoding: 'utf8', stdio: 'pipe', timeout: 20_000, env: { ...process.env, SKULKR_AGENTS: file(), SKULKR_TENANTS: join(dir, 'none.json'), SKULKR_CONFIG: '' } });
    expect(run).toThrow('--tenant takes a value');
    expect(existsSync(file())).toBe(false);
  }, 30_000);

  it("sets the machine's table though the tenant registry is malformed", () => {
    writeFileSync(join(dir, 'tenants.json'), '{ not json');
    execFileSync('node', [join(__dirname, '..', 'bin', 'skulkr.mjs'), 'agents', 'set', 'fix', '--model', 'haiku'], { cwd: dir, encoding: 'utf8', stdio: 'pipe', timeout: 20_000, env: { ...process.env, SKULKR_AGENTS: file(), SKULKR_TENANTS: join(dir, 'tenants.json'), SKULKR_CONFIG: '' } });
    expect(stored().fix.model).toBe('haiku');
  }, 30_000);

  it('is entered from the command line by --tenant alone, never by running inside the repository', () => {
    const repo = join(dir, 'repo');
    mkdirSync(join(repo, '.skulkr'), { recursive: true });
    const config = join(repo, '.skulkr', 'config.mjs');
    writeFileSync(config, `export default { name: 'proj', state: ${JSON.stringify(join(dir, 'state'))} };\n`);
    writeFileSync(join(dir, 'tenants.json'), JSON.stringify([{ name: 'proj', config }, { name: 'gone', config: join(dir, 'gone.mjs') }]));
    const bin = (...args: string[]) => JSON.parse(execFileSync('node', [join(__dirname, '..', 'bin', 'skulkr.mjs'), 'agents', ...args, '--json'], { cwd: repo, encoding: 'utf8', timeout: 20_000, env: { ...process.env, SKULKR_AGENTS: file(), SKULKR_TENANTS: join(dir, 'tenants.json'), SKULKR_CONFIG: '' } }));
    bin('set', 'fix', '--model', 'sonnet', '--tenant', 'proj');
    expect(own().fix.model).toBe('sonnet');
    expect(existsSync(file())).toBe(false);
    const machine = bin('set', 'fix', '--model', 'haiku');
    expect(stored().fix.model).toBe('haiku');
    expect(own().fix.model).toBe('sonnet');
    expect(machine.tenants).toEqual([{ name: 'proj', stages: ['fix'], account: null }, { name: 'gone', stages: [], account: null }]);
  }, 30_000);
});

describe('skulkr agents account', () => {
  let home: string | undefined;
  const signIn = (name: string, state: object = { oauthAccount: { emailAddress: 'x' } }) => {
    mkdirSync(join(dir, name), { recursive: true });
    writeFileSync(name === '.claude' ? join(dir, '.claude.json') : join(dir, name, '.claude.json'), JSON.stringify(state));
  };
  beforeEach(() => {
    home = process.env.HOME;
    process.env.HOME = dir;
    signIn('.claude');
    signIn('.claude-pw');
    signIn('.claude-new', {});
    mkdirSync(join(dir, '.claude-empty-x'));
  });
  afterEach(() => { process.env.HOME = home; });

  it('offers the accounts signed in here, and sets one by label or directory, keeping the rows', () => {
    run('set', 'fix', '--effort', 'high');
    const list = JSON.parse(run('--json')[0]);
    expect(list.account).toBeNull();
    expect(list.accounts).toEqual([{ dir: join(dir, '.claude'), label: 'CLAUDE' }, { dir: join(dir, '.claude-pw'), label: 'PW' }]);
    expect(run().at(-1)).toBe('Claude jobs on this machine run as the account each run was started under');
    for (const name of ['pw', '~/.claude-pw', '.claude-pw', join(dir, '.claude-pw')]) {
      run('account', name);
      expect(stored()).toEqual({ fix: { harness: 'claude', effort: 'high' }, account: join(dir, '.claude-pw') });
      run('unset', 'account');
      expect(stored()).toEqual({ fix: { harness: 'claude', effort: 'high' } });
    }
    expect(run('account', 'PW').at(-1)).toBe(`Claude jobs on this machine run as PW (${join(dir, '.claude-pw')})`);
  });

  it("names the dashboard's as the drains' where none is set", () => {
    const before = process.env.SKULKR_DASHBOARD_ACCOUNT;
    process.env.SKULKR_DASHBOARD_ACCOUNT = join(dir, 'dashboard.json');
    try {
      const dash = join(dir, '.claude-pw');
      writeFileSync(join(dir, 'dashboard.json'), JSON.stringify({ account: dash }));
      expect(JSON.parse(run('--json')[0]!)).toMatchObject({ account: null, drainAccount: dash });
      expect(run().at(-1)).toBe(`Claude jobs on this machine run as the account each run was started under, a drain's as the dashboard's, PW (${dash})`);
      expect(run('account', 'claude').at(-1)).toBe(`Claude jobs on this machine run as CLAUDE (${join(dir, '.claude')})`);
    } finally {
      process.env.SKULKR_DASHBOARD_ACCOUNT = before;
    }
  });

  it('refuses an account not signed in here, naming those that are', () => {
    expect(() => run('account', 'new')).toThrow(/no Claude account new .*CLAUDE .*PW/);
    expect(() => run('account')).toThrow(/usage/);
    expect(existsSync(file())).toBe(false);
  });

  it("sets a repository's own over the machine's, and says whose differs", () => {
    const before = process.env.SKULKR_TENANT_AGENTS;
    process.env.SKULKR_TENANT_AGENTS = join(dir, 'tenants');
    try {
      const cfg = resolveConfig({ name: 'proj', state: join(dir, 'state') });
      const inProj = (...args: string[]) => {
        const lines: string[] = [];
        agentsCommand(cfg, args, (l: string) => lines.push(l), { tenant: 'proj' });
        return lines;
      };
      run('account', 'PW');
      expect(JSON.parse(inProj('--json')[0]!)).toMatchObject({ account: null, machineAccount: join(dir, '.claude-pw') });
      expect(JSON.parse(inProj('account', 'claude', '--json')[0]!)).toMatchObject({ account: join(dir, '.claude'), machineAccount: join(dir, '.claude-pw') });
      expect(stored().account).toBe(join(dir, '.claude-pw'));
      const lines: string[] = [];
      agentsCommand(resolveConfig({}), [], (l: string) => lines.push(l), { tenants: [{ name: 'proj', cfg }] });
      expect(lines.at(-1)).toMatch(/run as PW \(.*\) \(proj: CLAUDE\)$/);
    } finally {
      process.env.SKULKR_TENANT_AGENTS = before;
    }
  });
});
