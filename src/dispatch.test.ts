import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveConfig } from './config.mjs';
import { withAgentRows } from './agentTable.mjs';
import { accountOf, clearHold, readAccount, recordReading } from './quotaStore.mjs';
import { localScourConfigOf } from './saturate.mjs';
import { matchShell } from './jobs.mjs';
import { cameHome, dispatch, earlierMinutes, earlierReview, isPaidFor } from './dispatch.mjs';

const dirs: string[] = [];
const job = (files: Record<string, string>) => {
  const to = mkdtempSync(join(tmpdir(), 'skulkr-job-'));
  dirs.push(to);
  mkdirSync(to, { recursive: true });
  for (const [name, text] of Object.entries(files)) writeFileSync(join(to, name), text);
  return { to };
};
const ok = JSON.stringify({ type: 'result', is_error: false, result: 'done', total_cost_usd: 1 });
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe('cameHome', () => {
  it('reuses a fixer that exited with a reply and an mbox', () => {
    expect(cameHome(job({ exit: '0', 'claude.json': ok, 'fix.mbox': '' }), 'fix')).toBeDefined();
  });
  it('runs again a job with no exit, an error reply, or a fixer with no mbox', () => {
    expect(cameHome(job({ 'claude.json': ok, 'fix.mbox': '' }), 'fix')).toBeUndefined();
    expect(cameHome(job({ exit: '1', 'claude.json': ok.replace('"is_error":false', '"is_error":true') }), 'match')).toBeUndefined();
    expect(cameHome(job({ exit: '0', 'claude.json': ok }), 'fix')).toBeUndefined();
  });
  it('reads a conflict repair and a scan prove with the harness of their own stage', () => {
    const events = readFileSync(fileURLToPath(new URL('./agent/fixtures/codex-events.jsonl', import.meta.url)), 'utf8');
    const cfg = withAgentRows(resolveConfig({}), { conflict: { harness: 'codex', model: 'gpt-x', effort: null }, scanProve: { harness: 'codex', model: 'gpt-x', effort: null } });
    for (const role of ['conflict', 'scanProve']) {
      expect(cameHome(job({ exit: '0', 'codex.jsonl': events, 'fix.mbox': '' }), role, cfg)).toBeDefined();
      expect(cameHome(job({ exit: '0', 'codex.jsonl': events }), role, cfg)).toBeUndefined();
    }
    expect(cameHome(job({ exit: '0', 'codex.jsonl': events, 'fix.mbox': '' }), 'repair', cfg)).toBeUndefined();
  });
  it('reuses a repair only with its mbox, and a verify job by its verdict alone', () => {
    expect(cameHome(job({ exit: '0', 'claude.json': ok }), 'repair')).toBeUndefined();
    expect(cameHome(job({ exit: '0', 'claude.json': ok, 'fix.mbox': '' }), 'repair')).toBeDefined();
    expect(cameHome(job({ 'verify.exit': '1\n' }), 'verify')).toEqual({ exit: '1', raw: '' });
    expect(cameHome(job({}), 'verify')).toBeUndefined();
  });
  it('runs again a review that never reached its done line', () => {
    expect(cameHome(job({ exit: '0', 'claude.json': ok, 'findings.md': '1. a finding\n' }), 'review-A')).toBeUndefined();
  });
});

describe('dispatch', () => {
  it("stops relaunching a job a placing runner keeps refusing once the run's stop is requested", async () => {
    const said: string[] = [];
    let stopped = false;
    const ctx = {
      cfg: {}, frozen: '/nowhere', base: 'b', say: (l: string) => said.push(l), usage: () => {}, refuse: () => {},
      stopped: () => stopped,
      acquire: async () => ({ node: 'placed', placed: true, release: () => {} }),
      runner: { run: async () => {
        stopped = true;
        return { status: 1, refused: true };
      } },
    };
    const spec = { ...job({}), logPath: join(job({}).to, 'v.log'), kind: 'test', shell: 'true', task: 't', timeoutMin: 5 };
    const got = await dispatch(ctx, { id: 'a' }, 'verify', spec);
    expect(got).toMatchObject({ launched: false });
    expect(said).toEqual(['verify a refused by placed; stop requested, so not launched']);
  });
});

describe('dispatch of a model job cut off mid-run', () => {
  it('counts a job that started and left no exit as run, and never launches it again', async () => {
    const spec = { ...job({}), kind: 'review', shell: 'true', task: 't', timeoutMin: 5 };
    let runs = 0;
    const usages: unknown[] = [];
    const ctx = {
      cfg: {}, frozen: '/nowhere', base: 'b', say: () => {}, usage: (u: unknown) => usages.push(u), refuse: () => {}, budget: { match: 1 },
      acquire: async () => ({ node: 'placed', placed: true, release: () => {} }),
      runner: { run: async () => {
        runs += 1;
        writeFileSync(join(spec.to, 'started'), '2026-11-21T00:00:00Z\n');
        return { status: 124 };
      } },
    };
    const got = await dispatch(ctx, { id: 'a' }, 'match', { ...spec, logPath: join(spec.to, 'j.log') });
    expect(runs).toBe(1);
    expect(got).toMatchObject({ status: 124, launched: true });
    expect(usages).toHaveLength(1);
  }, 10_000);

  it("never reads an earlier launch's exit and reply as the answer of a relaunch that did not run", async () => {
    const refusal = JSON.stringify({ type: 'result', is_error: true, result: 'usage limit', total_cost_usd: 2 });
    const spec = { ...job({ exit: '1', 'claude.json': refusal }), kind: 'review', shell: 'true', task: 't', timeoutMin: 5 };
    let stopped = false;
    const usages: unknown[] = [];
    const ctx = {
      cfg: {}, frozen: '/nowhere', base: 'b', say: () => {}, usage: (u: unknown) => usages.push(u), refuse: () => {}, budget: { match: 1 },
      stopped: () => stopped,
      acquire: async () => ({ node: 'placed', placed: true, release: () => {} }),
      runner: { run: async () => {
        stopped = true;
        return { status: 1, refused: true };
      } },
    };
    const got = await dispatch(ctx, { id: 'a' }, 'match', { ...spec, logPath: join(spec.to, 'j.log') });
    expect(got).toMatchObject({ launched: false, reply: '' });
    expect(usages).toMatchObject([{ costUsd: 0, terminalReason: 'no envelope' }]);
  });
});

describe('dispatch of a model job the usage limit stopped', () => {
  // A parked job compares clocks at each poll, so each wait moves the clock on.
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); });
  afterEach(() => { vi.useRealTimers(); });
  const pass = (ms: number) => vi.setSystemTime(Date.now() + ms);

  it('waits for the reset and runs it again, whole, taking the second answer as its own', async () => {
    const limited = JSON.stringify({ type: 'result', is_error: true, result: 'You have hit your usage limit', total_cost_usd: 2 });
    const spec = { ...job({}), kind: 'review', shell: 'true', task: 't', timeoutMin: 5 };
    let runs = 0;
    const waits: number[] = [];
    const said: string[] = [];
    const ctx = {
      cfg: {}, frozen: '/nowhere', base: 'b', say: (l: string) => said.push(l), usage: () => {}, refuse: () => {}, budget: { match: 1 },
      sleep: async (ms: number) => { waits.push(ms); pass(ms); },
      acquire: async () => ({ node: 'placed', placed: true, release: () => {} }),
      runner: { run: async () => {
        runs += 1;
        writeFileSync(join(spec.to, 'started'), '2026-11-24T22:00:00Z\n');
        writeFileSync(join(spec.to, 'exit'), '0');
        writeFileSync(join(spec.to, 'claude.json'), runs === 1 ? limited : ok);
        return { status: 0 };
      } },
    };
    const got = await dispatch(ctx, { id: 'a' }, 'match', { ...spec, logPath: join(spec.to, 'j.log') });
    expect(runs).toBe(2);
    expect(got).toMatchObject({ status: 0, reply: 'done' });
    // The reset it cannot read is taken for 15 minutes on, and two more let the limit go.
    expect(waits.reduce((a, b) => a + b, 0)).toBe(17 * 60_000);
    expect(said).toEqual([expect.stringMatching(/^match a: stopped by the usage limit; parked until /)]);
  });

  /** A dispatch on Codex refused until Dec 21st, 2099, `ctx` over its context, and what it did. */
  const refusedOnCodex = (ctx: object) => {
    vi.setSystemTime(new Date(2099, 11, 19, 9, 0));
    const limited = JSON.stringify({ type: 'turn.failed', error: { message: "You've hit your usage limit. Try again at Dec 21st, 2099 4:01 PM." } });
    const spec = { ...job({}), kind: 'review', shell: 'true', task: 't', timeoutMin: 5 };
    const did = { ranAt: [] as number[], usages: [] as object[], slots: 0 };
    const go = () => dispatch({
      cfg: withAgentRows({ codex: {} }, { match: { harness: 'codex', model: null, effort: null } }), frozen: '/nowhere', base: 'b', say: () => {}, usage: (u: object) => did.usages.push(u), refuse: () => {}, budget: { match: 1 },
      sleep: async (ms: number) => { expect(did.slots).toBe(0); pass(ms); },
      acquire: async () => { did.slots += 1; return { node: 'placed', placed: true, release: () => { did.slots -= 1; } }; },
      runner: { run: async () => {
        did.ranAt.push(Date.now());
        writeFileSync(join(spec.to, 'exit'), did.ranAt.length < 2 ? '1' : '0');
        writeFileSync(join(spec.to, 'codex.jsonl'), did.ranAt.length < 2 ? limited : JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: 'done' } }));
        return { status: 0 };
      } },
      ...ctx,
    }, { id: 'a' }, 'match', { ...spec, logPath: join(spec.to, 'j.log') });
    return { did, go };
  };

  it('parks until a reset days off, launching nothing and holding no slot meanwhile', async () => {
    const { did, go } = refusedOnCodex({});
    expect(await go()).toMatchObject({ reply: 'done' });
    expect(did.ranAt).toEqual([new Date(2099, 11, 19, 9, 0).getTime(), new Date(2099, 11, 21, 16, 3).getTime()]);
    expect(did.usages.filter((u) => 'limited' in u)).toHaveLength(1);
  });

  it('ends a parked job once its run is halted, with no answer of its own', async () => {
    let naps = 0;
    const { did, go } = refusedOnCodex({ halted: () => naps > 3, sleep: async (ms: number) => { naps += 1; pass(ms); } });
    expect(await go()).toMatchObject({ launched: false, held: true, reply: '' });
    expect(did.ranAt).toHaveLength(1);
    expect(naps).toBe(4);
  });

  it('parks no job whose wait would keep a lock', async () => {
    const { did, go } = refusedOnCodex({ refuseHeld: true, sleep: async () => { throw new Error('waited'); } });
    expect(await go()).toMatchObject({ launched: false, held: true });
    expect(did.ranAt).toHaveLength(1);
  });

  it('takes the stopped answer as it is once the run is stopped', async () => {
    const limited = JSON.stringify({ type: 'result', is_error: true, result: 'You have hit your usage limit', total_cost_usd: 2 });
    const spec = { ...job({}), kind: 'review', shell: 'true', task: 't', timeoutMin: 5 };
    let runs = 0;
    const ctx = {
      cfg: {}, frozen: '/nowhere', base: 'b', say: () => {}, usage: () => {}, refuse: () => {}, budget: { match: 1 }, stopped: () => true,
      sleep: async () => {},
      acquire: async () => ({ node: 'placed', placed: true, release: () => {} }),
      runner: { run: async () => { runs += 1; writeFileSync(join(spec.to, 'exit'), '0'); writeFileSync(join(spec.to, 'claude.json'), limited); return { status: 0 }; } },
    };
    await dispatch(ctx, { id: 'a' }, 'match', { ...spec, logPath: join(spec.to, 'j.log') });
    expect(runs).toBe(1);
  });
});

describe("dispatch on an account near its limits", () => {
  const cfg = { ...resolveConfig({}), claude: { ...resolveConfig({}).claude, configDir: '/x/.claude-pw' } } as any;
  const PW = accountOf(cfg);
  const was = process.env.SKULKR_QUOTA;
  const soon = () => Date.now() + 3_600_000;
  const line = (r: object) => `skulkr: quota ${JSON.stringify({ at: Date.now(), ...r })}\n`;
  beforeEach(() => {
    process.env.SKULKR_QUOTA = mkdtempSync(join(tmpdir(), 'skulkr-quota-'));
    dirs.push(process.env.SKULKR_QUOTA);
  });
  afterEach(() => { process.env.SKULKR_QUOTA = was; });

  /** A dispatch context whose every wait calls `onWait`, and whose jobs do what `run(n, log, to)` says of launch `n`. */
  const at = (run: (n: number, log: any, to: string) => void, { onWait = () => {}, role = 'match', ...over }: any = {}) => {
    const { to } = job({});
    const said: string[] = [];
    const usages: any[] = [];
    let runs = 0;
    let slots = 0;
    const ctx = {
      cfg, frozen: '/nowhere', base: 'b', say: (l: string) => said.push(l), usage: (u: object) => usages.push(u), refuse: () => {}, budget: { match: 1, fix: 1 },
      sleep: async () => onWait(),
      acquire: async () => { slots += 1; return { node: 'local', release: () => {} }; },
      runner: { onThisMachine: true, run: async (_job: any, { log }: any) => { runs += 1; run(runs, log, to); return { status: 0 }; } },
      ...over,
    };
    const spec = { to, kind: 'review', shell: 'true', task: 't', timeoutMin: 5, logPath: join(to, 'j.log') };
    return { to, said, usages, count: () => ({ runs, slots }), go: () => dispatch(ctx, { id: 'a' }, role, spec) };
  };
  const finish = (to: string, raw = ok) => {
    for (const [f, text] of Object.entries({ started: 'x', exit: '0', 'claude.json': raw, 'fix.mbox': 'patches' })) writeFileSync(join(to, f), text);
  };

  it('takes no slot while held, and none at all once the run is halted', async () => {
    recordReading(PW, { at: Date.now(), fiveHour: { used: 85, resetsAt: soon() } }, Date.now());
    let halted = false;
    const j = at(() => {}, { onWait: () => { halted = true; }, halted: () => halted });
    const got = await j.go();
    expect(got).toMatchObject({ launched: false, held: true, reply: '', minutes: 0, usage: { weightedTokens: 0 } });
    expect(j.count()).toEqual({ runs: 0, slots: 0 });
    expect(j.usages).toEqual([]);
  });

  it("a round's deadline ends the wait", async () => {
    recordReading(PW, { at: Date.now(), fiveHour: { used: 85, resetsAt: soon() } }, Date.now());
    expect(await at(() => {}, { deadline: new Date(Date.now() - 1) }).go()).toMatchObject({ launched: false, held: true });
  });

  it("records a job's readings as it runs, and keeps them out of its log", async () => {
    const j = at((_n, log, to) => { log.write(`hello\n${line({ weekly: { used: 12, resetsAt: soon() }, overage: false })}`); finish(to); });
    expect(await j.go()).toMatchObject({ launched: true, reply: 'done' });
    expect(readAccount(PW, Date.now()).reading).toMatchObject({ weekly: { used: 12 } });
    expect(readFileSync(join(j.to, 'j.log'), 'utf8')).toBe('hello\n');
  });

  it('records a placed job\'s readings under the node the runner names', async () => {
    const j = at(() => {}, { cfg: { ...cfg, runner: 'onto' }, acquire: async () => ({ node: 'placed', placed: true, release: () => {} }), runner: { run: async (_job: any, { log, onNode }: any) => {
      log.write(line({ weekly: { used: 12, resetsAt: soon() } }));
      onNode('studio');
      finish(j.to);
      return { status: 0, node: 'studio' };
    } } });
    await j.go();
    expect(readAccount(accountOf(cfg, 'studio'), Date.now()).reading).toMatchObject({ weekly: { used: 12 } });
    expect(readAccount(PW, Date.now()).reading).toBeNull();
  });

  it('a job stopped in overage is not counted, and leaves no fix.mbox, exit or result', async () => {
    const left: boolean[] = [];
    const j = at((n, log, to) => {
      if (n > 1) return finish(to);
      log.write(line({ weekly: { used: 12, resetsAt: soon() }, overage: true }));
      finish(to, JSON.stringify({ type: 'result', subtype: 'quota_overage', is_error: true }));
    }, { role: 'fix', onWait: () => {
      left.push(...['fix.mbox', 'exit', 'claude.json'].map((f) => existsSync(join(j.to, f))));
      clearHold(PW, Date.now());
    } });
    expect(await j.go()).toMatchObject({ launched: true, reply: 'done' });
    expect(left).toEqual([false, false, false]);
    expect(j.count().runs).toBe(2);
    expect(j.usages).toHaveLength(1);
    expect(j.said.join('\n')).toContain('fix a: stopped, since its account went into usage overage');
  });

  it('a job that looks metered counts, and holds the account', async () => {
    const metered = JSON.stringify({ type: 'result', is_error: false, result: 'done', total_cost_usd: 1, usage: { cache_creation_input_tokens: 9 } });
    // As scour runs its jobs here: the cache lifetime left to Claude Code for a match, and a fix kept on five minutes.
    const guarded = { ...localScourConfigOf(cfg, { account: '/x/.claude-pw' }), runner: cfg.runner };
    expect(await at((_n, _l, to) => finish(to, metered), { cfg: guarded, role: 'fix' }).go()).toMatchObject({ launched: true, reply: 'done' });
    expect(readAccount(PW, Date.now()).holds).toEqual([]);
    expect(await at((_n, _l, to) => finish(to, metered), { cfg: guarded }).go()).toMatchObject({ launched: true, reply: 'done' });
    expect(readAccount(PW, Date.now()).holds.map((h: any) => h.kind)).toEqual(['overage']);
  });

  it.each([['stopped', { stopped: () => true }], ['halted', { halted: () => true }], ['past its deadline', { deadline: new Date(Date.now() - 1) }]])(
    'a run %s still launches its jobs under way while nothing holds the account', async (_what, over) => {
      recordReading(PW, { at: Date.now(), fiveHour: { used: 10, resetsAt: soon() } }, Date.now());
      expect(await at((_n, _l, to) => finish(to), over).go()).toMatchObject({ launched: true, reply: 'done' });
    });

  it('a job stopped in overage with no hold to wait on ends, rather than launching again and again', async () => {
    process.env.SKULKR_QUOTA = 'off';
    const j = at((n, _l, to) => {
      if (n > 5) throw new Error('launched again and again');
      finish(to, JSON.stringify({ type: 'result', subtype: 'quota_overage', is_error: true }));
    });
    expect(await j.go()).toMatchObject({ status: 1, launched: true, reply: '' });
    expect(j.count().runs).toBeLessThanOrEqual(2);
    expect(existsSync(join(j.to, 'claude.json'))).toBe(false);
  });

  it('gives its slot back when a hold comes while it waits for one', async () => {
    let released = 0;
    const j = at((_n, _l, to) => finish(to), {
      onWait: () => { clearHold(PW, Date.now()); },
      acquire: async () => {
        if (!released) recordReading(PW, { at: Date.now(), overage: true }, Date.now());
        return { node: 'local', release: () => { released += 1; } };
      },
    });
    expect(await j.go()).toMatchObject({ launched: true });
    // A local model job holds two slots, its role's and an agent's: both given back, then taken again.
    expect(released).toBe(4);
    expect(j.count().runs).toBe(1);
  });
});

describe("dispatch under the agents table's account", () => {
  const base = resolveConfig({});
  const cfg = { ...base, claude: { ...base.claude, configDir: '/x/.claude-start' } } as any;
  const was = { quota: process.env.SKULKR_QUOTA, agents: process.env.SKULKR_AGENTS };
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'skulkr-account-'));
    dirs.push(dir);
    process.env.SKULKR_QUOTA = join(dir, 'quota');
    process.env.SKULKR_AGENTS = join(dir, 'agents.json');
  });
  afterEach(() => { process.env.SKULKR_QUOTA = was.quota; process.env.SKULKR_AGENTS = was.agents; });
  const set = (name: string) => writeFileSync(process.env.SKULKR_AGENTS!, JSON.stringify({ account: `/x/.claude-${name}`, pad: 'x'.repeat(name.length) }));
  const accountIn = (shell: string) => /CLAUDE_CONFIG_DIR=(\S+)/.exec(shell)?.[1];

  const go = async (run: (n: number, log: any, to: string) => void, over: any = {}) => {
    const { to } = job({});
    const shells: string[] = [];
    const accounts: string[] = [];
    const said: string[] = [];
    const ctx = {
      cfg, frozen: '/nowhere', base: 'b', say: (l: string) => said.push(l), usage: () => {}, refuse: () => {}, budget: { match: 1, fix: 1 },
      sleep: async () => {}, onAccount: (d: string) => accounts.push(d),
      acquire: async () => ({ node: 'local', release: () => {} }),
      runner: { onThisMachine: true, run: async (j: any, { log }: any) => {
        shells.push(j.shell);
        run(shells.length, log, to);
        for (const [f, text] of Object.entries({ started: 'x', exit: '0', 'claude.json': ok })) if (!existsSync(join(to, f))) writeFileSync(join(to, f), text);
        return { status: 0 };
      } },
      ...over,
    };
    const got = await dispatch(ctx, { id: 'a' }, 'match', { to, kind: 'review', shell: (c: any) => matchShell(c, 'a', 1), task: 't', timeoutMin: 5, logPath: join(to, 'j.log') });
    return { got, ran: shells.map(accountIn), accounts, said };
  };

  it('launches as the account set when it starts, not when the run did, and records its readings there', async () => {
    const { ran, accounts } = await go((_n, log) => {
      // Changed while it runs: what it reports is still its own account's.
      set('later');
      log.write(`skulkr: quota ${JSON.stringify({ at: Date.now(), weekly: { used: 12, resetsAt: Date.now() + 3_600_000 } })}\n`);
    }, { acquire: async () => { set('pw'); return { node: 'local', release: () => {} }; } });
    expect(ran).toEqual(['/x/.claude-pw']);
    expect(accounts).toEqual(['/x/.claude-pw']);
    expect(readAccount(accountOf({ claude: { configDir: '/x/.claude-pw', fixed: true } }), Date.now()).reading).toMatchObject({ weekly: { used: 12 } });
    expect(readAccount(accountOf({ claude: { configDir: '/x/.claude-later', fixed: true } }), Date.now()).reading).toBeNull();
  });

  it('keeps the starting account with none set, a fixed one whatever is set, and a fleet job its config\'s', async () => {
    expect((await go(() => {})).ran).toEqual(['/x/.claude-start']);
    set('pw');
    expect((await go(() => {}, { cfg: { ...cfg, claude: { ...cfg.claude, fixed: true } } })).ran).toEqual(['/x/.claude-start']);
    const fleet = await go(() => {}, { cfg: { ...cfg, runner: 'onto' }, acquire: async () => ({ node: 'studio', release: () => {} }), runner: { run: async (j: any) => { fleetShells.push(j.shell); return { status: 1, refused: true }; } }, stopped: () => true });
    expect(fleet.accounts).toEqual([]);
    expect(fleetShells.map(accountIn)).toEqual(['/x/.claude-start']);
  });
  const fleetShells: string[] = [];

  it('goes on once a held or parked job is moved to another account', async () => {
    set('pw');
    recordReading(accountOf(cfg), { at: Date.now(), fiveHour: { used: 85, resetsAt: Date.now() + 3_600_000 } }, Date.now());
    const held = await go(() => {}, { sleep: async () => set('other') });
    expect(held.ran).toEqual(['/x/.claude-other']);

    set('pw');
    process.env.SKULKR_QUOTA = 'off';
    const reset = new Date(Date.now() + 2 * 3_600_000).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).replace(/\s/g, '').toLowerCase();
    const limited = JSON.stringify({ type: 'result', is_error: true, result: `You've hit your session limit · resets ${reset}` });
    const parked = await go((n, _log, to) => { if (n === 1) writeFileSync(join(to, 'claude.json'), limited); }, { sleep: async () => set('third') });
    expect(parked.ran).toEqual(['/x/.claude-pw', '/x/.claude-third']);
    expect(parked.said.at(-1)).toBe('match a: resumed, on THIRD now');
  });
});

describe('dispatch of a refused job', () => {
  it('spends none of its launch retries on refusals', async () => {
    const spec = { ...job({}), kind: 'review', shell: 'true', task: 't', timeoutMin: 5 };
    const answers = ['refused', 'refused', 'failed', 'ran'];
    let runs = 0;
    const ctx = {
      cfg: {}, frozen: '/nowhere', base: 'b', say: () => {}, usage: () => {}, refuse: () => {}, budget: { match: 1 },
      acquire: async () => ({ node: 'studio', placed: false, release: () => {} }),
      runner: { run: async () => {
        const answer = answers[runs++];
        if (answer === 'refused') return { status: 1, refused: true };
        if (answer === 'failed') return { status: 1 };
        writeFileSync(join(spec.to, 'exit'), '0');
        writeFileSync(join(spec.to, 'claude.json'), ok);
        return { status: 0 };
      } },
    };
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      let settled = false;
      const done = dispatch(ctx, { id: 'a' }, 'match', { ...spec, logPath: join(spec.to, 'j.log') }).finally(() => (settled = true));
      // Each relaunch wait is set after file work the fake clock does not drive, so step it until dispatch answers.
      // By real time rather than a count of steps, which a loaded machine's file work outran (2026-12-24).
      for (const end = performance.now() + 4000; !settled && performance.now() < end;) {
        await new Promise((r) => setImmediate(r));
        await vi.advanceTimersByTimeAsync(60_000);
      }
      expect(await done).toMatchObject({ launched: true, reply: 'done' });
    } finally {
      vi.useRealTimers();
    }
    expect(runs).toBe(4);
  });
});

describe('dispatch on pinned nodes that all refuse', () => {
  it('gives the job up after the two hours a placing runner would retry it', async () => {
    const spec = { ...job({}), kind: 'review', shell: 'true', task: 't', timeoutMin: 5 };
    vi.useFakeTimers({ toFake: ['Date'] });
    let runs = 0;
    const said: string[] = [];
    try {
      const ctx = {
        cfg: {}, frozen: '/nowhere', base: 'b', say: (l: string) => said.push(l), usage: () => {}, refuse: () => {}, budget: { match: 1 },
        acquire: async () => ({ node: 'studio', placed: false, release: () => {} }),
        runner: { run: async () => {
          runs += 1;
          vi.setSystemTime(Date.now() + 30 * 60_000);
          return { status: 1, refused: true };
        } },
      };
      const got = await dispatch(ctx, { id: 'a' }, 'match', { ...spec, logPath: join(spec.to, 'j.log') });
      expect(got).toMatchObject({ launched: false });
    } finally {
      vi.useRealTimers();
    }
    expect(runs).toBe(5);
    expect(said.at(-1)).toBe('match a refused by studio; refused 5 times over 120 min, so not launched');
  });
});

describe('earlierMinutes', () => {
  it('answers how long a job that came home took, from its started stamp to its exit, or 0 without them', () => {
    const { to } = job({ started: '2026-11-24T18:30:04Z\n', exit: '0' });
    utimesSync(join(to, 'exit'), new Date('2026-11-24T18:32:40Z'), new Date('2026-11-24T18:32:40Z'));
    expect(earlierMinutes(to)).toBeCloseTo(2.6);
    expect(earlierMinutes(job({ exit: '0' }).to)).toBe(0);
  });
});

describe('earlierReview', () => {
  /** A night directory with area `x`'s file list and, when `done`, its finished reviewer A. */
  const night = (files: string, done: boolean) => {
    const dir = mkdtempSync(join(tmpdir(), 'skulkr-night-'));
    dirs.push(dir);
    mkdirSync(join(dir, 'areas', 'x'), { recursive: true });
    writeFileSync(join(dir, 'areas', 'x', 'files.txt'), files);
    mkdirSync(join(dir, 'jobs', 'x', 'A'), { recursive: true });
    if (done) {
      writeFileSync(join(dir, 'jobs', 'x', 'A', 'exit'), '0');
      writeFileSync(join(dir, 'jobs', 'x', 'A', 'claude.json'), ok);
      writeFileSync(join(dir, 'jobs', 'x', 'A', 'findings.md'), '## one\n<!-- done: 1 finding -->\n');
    }
    return dir;
  };
  const area = { id: 'x', files: ['a.ts', 'b.ts'] };

  it("copies in an earlier run's finished review of the same files, and never a fixer's or one over other files", () => {
    const now = night('a.ts\nb.ts\n', false);
    const spec = { to: join(now, 'jobs', 'x', 'A') };
    const ctx = { nightDir: now, earlierNights: [night('a.ts\n', true), night('a.ts\nb.ts\n', false), night('a.ts\nb.ts\n', true)] };
    expect(earlierReview(ctx, area, 'fix', spec)).toBeUndefined();
    expect(earlierReview(ctx, area, 'review-A', spec)).toBeDefined();
    expect(cameHome(spec, 'review-A')).toBeDefined();
    expect(earlierReview({ ...ctx, earlierNights: ctx.earlierNights.slice(0, 2) }, area, 'review-A', { to: join(night('', false), 'jobs', 'x', 'B') })).toBeUndefined();
  });
});

describe('isPaidFor', () => {
  const done = { exit: '0', 'claude.json': ok, 'findings.md': '## one\n<!-- done: 1 finding -->\n' };
  const ran = { exit: '0', 'claude.json': ok };
  const fixed = { ...ran, 'fix.mbox': '' };
  /** A night directory holding area `x`'s job directories and record files. */
  const night = (jobs: Record<string, Record<string, string>>, record: Record<string, string> = {}) => {
    const dir = mkdtempSync(join(tmpdir(), 'skulkr-night-'));
    dirs.push(dir);
    for (const [name, files] of Object.entries(jobs)) {
      mkdirSync(join(dir, 'jobs', 'x', name), { recursive: true });
      for (const [file, text] of Object.entries(files)) writeFileSync(join(dir, 'jobs', 'x', name, file), text);
    }
    mkdirSync(join(dir, 'areas', 'x'), { recursive: true });
    for (const [file, text] of Object.entries(record)) writeFileSync(join(dir, 'areas', 'x', file), text);
    return dir;
  };

  it('holds an area whose reviews, matcher, fixer and repairs all came home, whatever its verify jobs left', () => {
    expect(isPaidFor({}, night({ A: done, B: done, match: ran, fix: fixed, 'repair-1': fixed, 'verify-fix-gui': {} }), 'x')).toBe(true);
  });

  it('holds an area with nothing to fix once its reviews came home empty', () => {
    expect(isPaidFor({}, night({ A: done, B: done }, { 'match.json': '{"pairs":[],"a":[],"b":[]}' }), 'x')).toBe(true);
    expect(isPaidFor({}, night({ A: done, B: done }, { 'match.json': '{"pairs":[],"a":["one"],"b":[]}' }), 'x')).toBe(false);
  });

  it('does not hold an area with a job still to run: a review, its fixer, or a repair', () => {
    expect(isPaidFor({}, night({}), 'none')).toBe(false);
    expect(isPaidFor({}, night({ A: done, B: ran }), 'x')).toBe(false);
    expect(isPaidFor({}, night({ A: done, B: done, match: ran }, { 'match.json': '{"pairs":[],"a":["one"],"b":["two"]}' }), 'x')).toBe(false);
    expect(isPaidFor({}, night({ A: done, B: done, fix: fixed, 'repair-1': ran }), 'x')).toBe(false);
  });
});
