import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { withAgentRows } from './agentTable.mjs';
import { resolveConfig } from './config.mjs';
import { ledgerOf } from './ledger.mjs';
import { accountOf, clearHold, readAccount, recordReading } from './quotaStore.mjs';
import { localScourConfigOf, saturateArgsOf, saturateCommand } from './saturate.mjs';
import { cutOf, drainCut, writeCut } from './scourCut.mjs';
import { drainDelveCut } from './scourDelveCut.mjs';
import { drainFixQueue, writeFixQueue } from './scourFixQueue.mjs';
import { scourNext } from './scourSession.mjs';
import { fakeRunner, project, scratch } from './scourTestKit.ts';

const ACCOUNT = '/x/.claude-pw';
const PW = accountOf({ claude: { configDir: ACCOUNT } });
const env = { CLAUDE_CONFIG_DIR: ACCOUNT };
const HOUR = 3_600_000;
const was = process.env.SKULKR_QUOTA;
let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'skulkr-quota-'));
  process.env.SKULKR_QUOTA = dir;
});
afterEach(() => {
  process.env.SKULKR_QUOTA = was;
  rmSync(dir, { recursive: true, force: true });
});
const holdWeekly = () => recordReading(PW, { at: Date.now(), weekly: { used: 85, resetsAt: Date.now() + 90 * HOUR } }, Date.now());
const metered = { cache_creation_input_tokens: 900, cache_creation: { ephemeral_5m_input_tokens: 900, ephemeral_1h_input_tokens: 0 } };

describe('the drains', () => {
  const cfgIn = () => {
    const state = scratch();
    return { ...localScourConfigOf(resolveConfig({ name: 'proj', state }), {}, env), state, file: '/nonexistent/config.mjs' } as any;
  };
  /** Runs `drain` until it has polled a while, answering what it said. */
  const polls = async (drain: (say: (l: string) => void, stop: () => void) => Promise<unknown>) => {
    const said: string[] = [];
    let n = 0;
    await drain((l) => said.push(l), () => { n += 1; if (n > 5) throw new Error('enough'); }).catch((e) => { if (e.message !== 'enough') throw e; });
    return said;
  };

  it('the delve drain starts nothing while its account is held, and keeps its cut', async () => {
    holdWeekly();
    const cfg = withAgentRows(cfgIn(), { delveSources: [{ harness: 'claude', model: 'opus', effort: null }] });
    writeCut(cfg, 'delve', ['a', 'b']);
    const said = await polls((say, stop) => drainDelveCut(cfg, { root: cfg.state, say, liveDelves: () => { stop(); return []; }, holds: () => true, pollMs: 1 }));
    expect(said).toEqual(['delve cut: held, PW is at 85% of its weekly limit; waiting for `skulkr quota resume PW`']);
    expect(cutOf(cfg, 'delve')).toEqual(['a', 'b']);
  });

  it("a drain is held by the dashboard's account, not the one it was started under", async () => {
    holdWeekly();
    const { cfg, root } = project();
    const before = process.env.SKULKR_DASHBOARD_ACCOUNT;
    process.env.SKULKR_DASHBOARD_ACCOUNT = join(dir, 'dashboard.json');
    /** Runs the drain until it first says something, and fails with that. */
    const drain = () => {
      writeCut(cfg, 'delve', ['src']);
      return saturateCommand({ ...cfg, file: '/nonexistent/config.mjs' }, fakeRunner([]), root, ['delve', 'drain'], (l: string) => { throw new Error(l); }, { fleet: false, env: { CLAUDE_CONFIG_DIR: '/x/.claude-msb' } });
    };
    try {
      await expect(drain()).rejects.toThrow('delve cut: started src');
      writeFileSync(join(dir, 'dashboard.json'), JSON.stringify({ account: ACCOUNT }));
      await expect(drain()).rejects.toThrow('delve cut: held, PW is at 85%');
    } finally {
      process.env.SKULKR_DASHBOARD_ACCOUNT = before;
    }
  }, 20_000);

  it('a Codex delve starts while the Claude account is held', async () => {
    holdWeekly();
    const cfg = withAgentRows(cfgIn(), { delveSources: [{ harness: 'claude', model: 'opus', effort: null }] });
    writeCut(cfg, 'delve', ['a', 'b']);
    mkdirSync(join(cfg.state, 'scour'), { recursive: true });
    writeFileSync(join(cfg.state, 'scour', 'delve-sources.json'), JSON.stringify({ b: ['codex'] }));
    const said = await polls((say, stop) => drainDelveCut(cfg, { root: cfg.state, say, liveDelves: () => { stop(); return []; }, holds: () => true, pollMs: 1 }));
    expect(said.find((l) => l.includes('started'))).toMatch(/^delve cut: started b on codex /);
    expect(said.some((l) => l.includes('started a'))).toBe(false);
  }, 20_000);

  it('the fix drain waits too, and no hold on another account stops it', async () => {
    holdWeekly();
    const cfg = cfgIn();
    writeFixQueue(cfg, ['a']);
    writeCut(cfg, 'fix', ['a']);
    const drain = (c: any) => (say: (l: string) => void, stop: () => void) => drainFixQueue(c, { liveFixes: () => { stop(); return []; }, landing: () => false, holds: () => true, pool: () => ['a'], root: c.state, say, pollMs: 1 });
    expect(await polls(drain(cfg))).toEqual([expect.stringContaining('fix queue: held, PW is at 85%')]);
    const other = { ...cfg, claude: { ...cfg.claude, configDir: '/x/.claude-msb' } };
    expect((await polls(drain(other)))[0]).toMatch(/^fix queue: started a /);
  });

  it('says once that it holds and once that it goes on', async () => {
    const cfg = cfgIn();
    const said: string[] = [];
    let why: string | null = 'PW is full';
    let ids = ['a'];
    let checks = 0;
    await drainCut(cfg, 'triage', {
      above: () => { checks += 1; if (checks === 4) why = null; return ids; }, live: () => ids.length ? [] : [], heldBy: () => () => why,
      start: async () => { ids = []; return { exitCode: 0 } as any; }, putBack: () => {}, lanes: () => 1, refill: () => true, say: (l: string) => said.push(l), label: 'q', logOf: () => '', pollMs: 1,
    });
    expect(said).toEqual(['q: held, PW is full', 'q: resumed']);
  });
});

describe('a delve', () => {
  const delve = (root: string, cfg: any, runner: any, onSay: (l: string) => void, ...argv: string[]) =>
    saturateCommand(cfg, runner, root, ['src', '--max', '2', ...argv], onSay, { fleet: false, env });

  it('held before its next pass ends when halted, its passes kept', async () => {
    const { root, cfg } = project();
    const runner = fakeRunner([['A'], ['B']]);
    const said: string[] = [];
    await delve(root, cfg, { ...runner, run: async (job: any, opts: any) => { const r = await runner.run(job, opts); holdWeekly(); return r; } }, (l) => {
      said.push(l);
      if (/^saturate src: held, /.test(l)) void saturateCommand(cfg, runner, root, ['halt', 'src'], () => {});
    });
    expect(ledgerOf(cfg, 'src').occasions).toHaveLength(1);
    expect(said.filter((l) => / held, /.test(l))).toEqual(['saturate src: held, PW is at 85% of its weekly limit; waiting for `skulkr quota resume PW`']);
    expect(said.some((l) => l.startsWith('saturate src: canceled after 1 passes'))).toBe(true);
  }, 20_000);

  it('held as its review launches, then halted, ends without failing', async () => {
    const { root, cfg } = project();
    const runner = fakeRunner([['A']]);
    const said: string[] = [];
    await delve(root, cfg, { ...runner, unavailableNodes: () => { holdWeekly(); return new Set(); } }, (l) => {
      said.push(l);
      if (/^review-claude src: held, /.test(l)) void saturateCommand(cfg, runner, root, ['halt', 'src'], () => {});
    });
    expect(runner.tasks).toEqual([]);
    expect(said.some((l) => l.startsWith('saturate src: canceled after 0 passes'))).toBe(true);
  }, 20_000);

  it('held as its report is matched, then halted, leaves the report to the next delve', async () => {
    const { root, cfg } = project();
    const runner = fakeRunner([['A'], ['B']]);
    let reviews = 0;
    await delve(root, cfg, { ...runner, run: async (job: any, opts: any) => {
      const r = await runner.run(job, opts);
      if (/-claude$/.test(job.task) && (reviews += 1) === 2) holdWeekly();
      return r;
    } }, (l) => { if (/^match src: held, /.test(l)) void saturateCommand(cfg, runner, root, ['halt', 'src'], () => {}); });
    expect(ledgerOf(cfg, 'src').occasions).toHaveLength(1);
    expect(ledgerOf(cfg, 'src').unfolded).toHaveLength(1);
  }, 20_000);

  it('a metered pass is kept and the delve waits', async () => {
    const { root, cfg } = project();
    const said: string[] = [];
    let placed: string[] = [];
    await delve(root, cfg, fakeRunner([['A'], ['B']], { usage: metered }), (l) => {
      said.push(l);
      if (!/ held, /.test(l)) return;
      if (/^saturate/.test(l)) {
        expect(ledgerOf(cfg, 'src').occasions).toHaveLength(1);
        placed = readAccount(PW, Date.now()).holds.map((h: any) => h.kind);
      }
      // The second review is metered as well, and holds its match: this clears each.
      clearHold(PW, Date.now());
    });
    expect(placed).toEqual(['overage']);
    expect(said).toContain('saturate src: held, PW is in usage overage, which is billed; waiting for `skulkr quota resume PW`');
    expect(ledgerOf(cfg, 'src').occasions).toHaveLength(2);
  }, 20_000);

  it('runs through any hold with --metered', async () => {
    holdWeekly();
    const { root, cfg } = project();
    await delve(root, cfg, fakeRunner([['A'], ['B']], { usage: metered }), () => {}, '--metered');
    expect(ledgerOf(cfg, 'src').occasions).toHaveLength(2);
    expect(localScourConfigOf(cfg, { metered: true }, env).quota.guard).toBe(false);
  });
});

describe('scour halt', () => {
  it('ends a fix run of one batch while its account is held', async () => {
    const { root, cfg } = project();
    mkdirSync(join(cfg.state, 'scour', 'src'), { recursive: true });
    writeFileSync(join(cfg.state, 'scour', 'src', 'lock'), JSON.stringify({ pid: process.pid, at: new Date().toISOString(), does: 'fix', max: 1, configDir: ACCOUNT }));
    const halt = () => saturateCommand(cfg, fakeRunner([]), root, ['halt', 'src'], () => {});
    await expect(halt()).rejects.toThrow('one batch');
    holdWeekly();
    await halt();
  });
});

describe('session mode', () => {
  it('scour next pauses on a held account, and hands the task out once it is cleared', async () => {
    const { root, cfg } = project();
    const config = scratch();
    mkdirSync(join(config, 'projects', '-proj'), { recursive: true });
    writeFileSync(join(config, 'projects', '-proj', 'sess.jsonl'), `${JSON.stringify({ type: 'assistant', message: { id: 's1', model: 'claude-opus-5-5', usage: { cache_creation: { ephemeral_1h_input_tokens: 900 } } } })}\n`);
    const session = { CLAUDE_PID: String(process.pid), CLAUDE_CODE_SESSION_ID: 'sess', CLAUDE_CONFIG_DIR: config };
    const own = accountOf({ claude: { configDir: config } });
    const next = (...argv: string[]) => scourNext(cfg, root, 'src', saturateArgsOf(cfg, argv), () => {}, session);
    recordReading(own, { at: Date.now(), weekly: { used: 90, resetsAt: Date.now() + HOUR } }, Date.now());
    expect(await next()).toEqual({ pause: 'CLAUDE is at 90% of its weekly limit; waiting for `skulkr quota resume CLAUDE`' });
    expect(await next('--metered')).toMatchObject({ task: 'review' });
    clearHold(own, Date.now());
    expect(await next()).toMatchObject({ task: 'review', key: '01-claude' });
  });
});
