import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { accountLabelFor, claudeDirOf, configDir, leaseBadgeOf, localCfg, pinAccount, withAccount } from './account.mjs';
import { recordDashboardAccount } from './dashboardAccount.mjs';
import { withState } from './agentTable.mjs';
import { resolveConfig } from './config.mjs';
import { ledgerDirOf, showAccount, withLedgerHeld } from './ledger.mjs';
import { leaseAt } from './lease.mjs';
import { localScourConfigOf } from './saturate.mjs';
import { sourcesAgentOf } from './saturateJobs.mjs';

describe('accountLabelFor', () => {
  it('names a `.claude-<name>` directory `<NAME>`, and none for plain `.claude` or no directory', () => {
    expect(accountLabelFor('/u/.claude-abc', {})).toBe('ABC');
    expect(accountLabelFor('/u/.claude', {})).toBeNull();
    expect(accountLabelFor(undefined, {})).toBeNull();
  });

  it('takes an override by path, then by name, an empty one hiding the badge', () => {
    expect(accountLabelFor('/u/.claude-abc', { '/u/.claude-abc': 'Home', '.claude-abc': 'X' })).toBe('Home');
    expect(accountLabelFor('/u/.claude', { '.claude': 'Main' })).toBe('Main');
    expect(accountLabelFor('/u/.claude-abc', { '.claude-abc': '' })).toBeNull();
  });
});

describe('configDir', () => {
  it('reads CLAUDE_CONFIG_DIR, else ~/.claude', () => {
    expect(configDir({ CLAUDE_CONFIG_DIR: '/u/.claude-abc' })).toBe('/u/.claude-abc');
    expect(configDir({})).toMatch(/\/\.claude$/);
  });
});

describe('leaseBadgeOf', () => {
  it("badges a lease whose jobs run on Codex GPT, and any other by its Claude account", () => {
    expect(leaseBadgeOf({ agent: 'codex', configDir: '/u/.claude-msb' }, {})).toBe('GPT');
    expect(leaseBadgeOf({ agent: 'claude', configDir: '/u/.claude-msb' }, {})).toBe('MSB');
    expect(leaseBadgeOf({ configDir: '/u/.claude-msb' }, {})).toBe('MSB');
  });
});

describe('sourcesAgentOf', () => {
  it('names the agent the sources share, so a Codex-only delve badges GPT, and claude for a mix', () => {
    expect(sourcesAgentOf({}, ['codex'])).toBe('codex');
    expect(leaseBadgeOf({ agent: sourcesAgentOf({}, ['codex']) })).toBe('GPT');
    expect(sourcesAgentOf({}, ['claude'])).toBe('claude');
    expect(sourcesAgentOf({}, ['claude', 'codex'])).toBe('claude');
    expect(leaseBadgeOf({ agent: 'Codex' })).toBe('GPT');
  });
});

describe('the account the agents table sets', () => {
  const was = { agents: process.env.SKULKR_AGENTS, tenants: process.env.SKULKR_TENANT_AGENTS, dashboard: process.env.SKULKR_DASHBOARD_ACCOUNT };
  let dir: string;
  let cfg: any;
  const set = (account: unknown, who = 'machine') => {
    mkdirSync(join(dir, 'tenants'), { recursive: true });
    writeFileSync(who === 'machine' ? process.env.SKULKR_AGENTS! : join(dir, 'tenants', `${who}.json`), JSON.stringify({ account }));
  };
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'skulkr-account-table-'));
    process.env.SKULKR_AGENTS = join(dir, 'agents.json');
    process.env.SKULKR_TENANT_AGENTS = join(dir, 'tenants');
    process.env.SKULKR_DASHBOARD_ACCOUNT = join(dir, 'dash', 'dashboard.json');
    cfg = localScourConfigOf(resolveConfig({ name: 'proj', state: join(dir, 'state'), claude: { configDir: '/u/.claude-fleet' } }), {}, { CLAUDE_CONFIG_DIR: '/u/.claude-start' });
  });
  afterEach(() => {
    process.env.SKULKR_AGENTS = was.agents;
    process.env.SKULKR_TENANT_AGENTS = was.tenants;
    process.env.SKULKR_DASHBOARD_ACCOUNT = was.dashboard;
    rmSync(dir, { recursive: true, force: true });
  });

  it("goes --account, the repository's, the machine's, then the starting one, read at each call", () => {
    expect(claudeDirOf(cfg)).toBe('/u/.claude-start');
    set('/u/.claude-machine');
    expect(claudeDirOf(cfg)).toBe('/u/.claude-machine');
    set('/u/.claude-own', 'proj');
    expect(claudeDirOf(cfg)).toBe('/u/.claude-own');
    expect(claudeDirOf(withState(cfg, join(dir, 'elsewhere')))).toBe('/u/.claude-own');
    const named = localScourConfigOf(cfg, { account: '/u/.claude-named' }, {});
    expect(claudeDirOf(named)).toBe('/u/.claude-named');
    expect(claudeDirOf(localCfg(named, { account: '/u/.claude-start' }))).toBe('/u/.claude-named');
    expect(claudeDirOf(localCfg(cfg, { account: '/u/.claude-start' }))).toBe('/u/.claude-own');
  });

  it("follows the dashboard's in a drain and its jobs alone, where no table sets one", () => {
    const base = resolveConfig({ name: 'proj', state: join(dir, 'state') });
    const env = { CLAUDE_CONFIG_DIR: '/u/.claude-start' };
    const drain = localScourConfigOf(base, { drain: true }, env);
    const itsJob = localScourConfigOf(base, {}, { ...env, SKULKR_DRAIN: '1' });
    expect(claudeDirOf(drain)).toBe('/u/.claude-start');
    recordDashboardAccount({ CLAUDE_CONFIG_DIR: '/u/.claude-dash', SKULKR_DASHBOARD_ACCOUNT: process.env.SKULKR_DASHBOARD_ACCOUNT });
    expect(claudeDirOf(drain)).toBe('/u/.claude-dash');
    expect(claudeDirOf(itsJob)).toBe('/u/.claude-dash');
    expect(claudeDirOf(localCfg(itsJob, { account: '/u/.claude-start' }))).toBe('/u/.claude-dash');
    expect(claudeDirOf(drain, false)).toBe('/u/.claude-start');
    expect(claudeDirOf(cfg)).toBe('/u/.claude-start');
    expect(claudeDirOf(localScourConfigOf(base, { drain: true, account: '/u/.claude-named' }, env))).toBe('/u/.claude-named');
    set('/u/.claude-machine');
    expect(claudeDirOf(drain)).toBe('/u/.claude-machine');
  });

  it('leaves a fleet job on its own sign-in, and a pinned one where it was', () => {
    const pinned = pinAccount(cfg);
    set('/u/.claude-machine');
    expect(claudeDirOf(cfg, false)).toBe('/u/.claude-start');
    expect(claudeDirOf(pinned)).toBe('/u/.claude-start');
    expect(claudeDirOf(withAccount({}, undefined))).toBeUndefined();
  });

  it('passes over an account a shell could read as more than a path', () => {
    for (const bad of ['/u/a b', '/u/$(x)', '/u/x;y', 'pw', '', 3, null]) {
      set(bad);
      expect(claudeDirOf(cfg), String(bad)).toBe('/u/.claude-start');
    }
  });

  it("is on a job holder's lease, and follows each job it starts", async () => {
    set('/u/.claude-machine');
    const lease = () => leaseAt(join(ledgerDirOf(cfg, 'a'), 'lock'));
    await withLedgerHeld(cfg, 'a', { about: { does: 'fix' } }, async () => {
      expect(lease().configDir).toBe('/u/.claude-machine');
      showAccount(cfg, ['a', 'unheld'], '/u/.claude-next');
      expect(lease()).toMatchObject({ configDir: '/u/.claude-next', does: 'fix', pid: process.pid });
    });
    expect(lease()).toBeUndefined();
  });
});
