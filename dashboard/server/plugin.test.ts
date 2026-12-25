// @vitest-environment node
import type { execFile } from 'node:child_process';
import { describe, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createServer, type AddressInfo } from 'node:net';
import { FRESH_MS, SKULKR_BIN, createKeptMap, createSharedRun, createRoutes, createSkulkrRunner, isWholeJson, listTenants, recordAccountOn, tenantArgs } from './plugin';
import { STALE_HEADER, parseTenantPath, tenantMapPath } from '../shared/routes';
import { nodeBin } from '../../src/nodeBin.mjs';

/** Lets a rebuild a route started without waiting for it finish. */
const settled = () => new Promise((done) => setTimeout(done, 0));

describe('createSharedRun', () => {
  it('shares one build among the calls made while it runs, and starts afresh after', async () => {
    let finish: (json: string) => void = () => {};
    const run = vi.fn(() => new Promise<string>((done) => { finish = done; }));
    const build = createSharedRun(run);
    const first = build();
    const second = build();
    expect(run).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledWith(['map']);
    finish('{"a":1}');
    expect(await first).toBe('{"a":1}');
    expect(await second).toBe('{"a":1}');
    void build();
    expect(run).toHaveBeenCalledTimes(2);
  });
});

describe('recordAccountOn', () => {
  it("records the account once the server listens on the dashboard's port, and on no other", async () => {
    const portOf = async (server: ReturnType<typeof createServer>, port = 0) => {
      await new Promise<void>((done) => server.listen(port, '127.0.0.1', done));
      return (server.address() as AddressInfo).port;
    };
    const record = vi.fn();
    const elsewhere = createServer();
    const free = await portOf(elsewhere);
    await new Promise((done) => elsewhere.close(done));
    recordAccountOn(elsewhere, free + 1, record);
    recordAccountOn(elsewhere, undefined, record);
    await portOf(elsewhere, free);
    await new Promise((done) => elsewhere.close(done));
    expect(record).not.toHaveBeenCalled();
    const own = createServer();
    recordAccountOn(own, free, record);
    await portOf(own, free);
    await new Promise((done) => own.close(done));
    expect(record).toHaveBeenCalledTimes(1);
  });
});

describe('createSkulkrRunner', () => {
  type Call = { file: string; args: readonly string[]; opts: { cwd?: string; env?: NodeJS.ProcessEnv } };
  /** An `execFile` that records each call and answers `stdout`, or fails with `stderr`. */
  function fakeExec(answer: { stdout?: string; stderr?: string; fail?: boolean }) {
    const calls: Call[] = [];
    const exec = ((file: string, args: readonly string[], opts: Call['opts'], cb: (e: Error | null, out: string, err: string) => void) => {
      calls.push({ file, args, opts });
      cb(answer.fail ? new Error('exit 1') : null, answer.stdout ?? '', answer.stderr ?? '');
    }) as unknown as typeof execFile;
    return { exec, calls };
  }

  it('runs the bin beside the dashboard in the project root, passing the environment through', async () => {
    const { exec, calls } = fakeExec({ stdout: '[]' });
    const env = { SKULKR_CONFIG: '/p/skulkr.config.mjs', SKULKR_ROOT: '/p' };
    expect(await createSkulkrRunner({ env, exec })(['defects', 'core.ops'])).toBe('[]');
    expect(SKULKR_BIN).toMatch(/\/bin\/skulkr\.mjs$/);
    expect(calls[0]).toMatchObject({ file: nodeBin(), args: [SKULKR_BIN, 'defects', 'core.ops'], opts: { cwd: '/p', env } });
  });

  it("fails with the CLI's own complaint", async () => {
    const { exec } = fakeExec({ fail: true, stderr: 'no skulkr.config.mjs in /x\n' });
    await expect(createSkulkrRunner({ env: {}, cwd: '/x', exec })(['map'])).rejects.toThrow('no skulkr.config.mjs in /x');
  });
});

describe('tenants', () => {
  it('lists the registry\'s tenants, or the one project the CLI finds when none is registered', async () => {
    const answers = (registry: string) => vi.fn(async (args: readonly string[]) => (args[0] === 'tenants' ? registry : '{"name":"solo"}'));
    expect(await listTenants(answers('[{"name":"weasel","config":"/w.mjs"},{"name":"b","config":"/b.mjs"}]')))
      .toEqual([{ name: 'weasel', registered: true }, { name: 'b', registered: true }]);
    expect(await listTenants(answers('[]'))).toEqual([{ name: 'solo', registered: false }]);
  });

  it('asks the CLI for a tenant\'s map and defects by its name, and for no tenant it does not read', () => {
    const list = [{ name: 'weasel', registered: true }, { name: 'solo', registered: false }];
    expect(tenantArgs(list, 'weasel', 'map', null)).toEqual(['map', '--tenant', 'weasel', '--cached-jobs']);
    expect(tenantArgs(list, 'weasel', 'area', 'core.ops')).toEqual(['defects', '--tenant', 'weasel', 'core.ops']);
    expect(tenantArgs(list, 'solo', 'map', null)).toEqual(['map', '--cached-jobs']);
    expect(tenantArgs(list, 'weasel', 'unpin', 'core.ops')).toEqual(['unpin', '--tenant', 'weasel', 'core.ops']);
    expect(tenantArgs(list, 'weasel', 'saturation', null)).toEqual(['saturate', '--tenant', 'weasel', 'ls', '--json']);
    expect(tenantArgs(list, 'weasel', 'cut', ['a', 'b'])).toEqual(['saturate', '--tenant', 'weasel', 'delve', 'run', 'a', 'b']);
    expect(tenantArgs(list, 'weasel', 'why', ['svg', 'c0ffee', '2026-12-11T00:00:00Z', 'a.ts'])).toEqual(['saturate', '--tenant', 'weasel', 'why', 'svg', 'c0ffee', '2026-12-11T00:00:00Z', 'a.ts']);
    expect(tenantArgs(list, 'weasel', 'cut', [])).toEqual(['saturate', '--tenant', 'weasel', 'delve', 'run']);
    expect(tenantArgs(list, 'weasel', 'split-cut', ['p'])).toEqual(['saturate', '--tenant', 'weasel', 'split', 'run', 'p']);
    expect(tenantArgs(list, 'weasel', 'split-cut', [])).toEqual(['saturate', '--tenant', 'weasel', 'split', 'run']);
    expect(tenantArgs(list, 'weasel', 'triage-cut', ['a'])).toEqual(['saturate', '--tenant', 'weasel', 'triage', 'run', 'a']);
    expect(tenantArgs(list, 'nope', 'map', null)).toBeNull();
  });

  it('reads a tenant route back from its path', () => {
    expect(parseTenantPath(`/base/${tenantMapPath('skulkr.demo')}`)).toEqual({ tenant: 'skulkr.demo', what: 'map' });
    expect(parseTenantPath('/base/api/t/a/area')).toEqual({ tenant: 'a', what: 'area' });
    expect(parseTenantPath('/base/api/t/a/pin')).toEqual({ tenant: 'a', what: 'pin' });
    expect(parseTenantPath('/base/api/tenants')).toBeNull();
  });
});

describe('createRoutes', () => {
  /** The routes over a CLI answering `answer`, with what each request is answered and what reaches the log. */
  function routesOver(answer: (args: readonly string[]) => Promise<string>) {
    const cli = vi.fn(answer);
    const logged: string[] = [];
    const handle = createRoutes({ cache: false }, cli, (t) => logged.push(t));
    const get = (url: string, method = 'GET') => new Promise<{ status: number; body: string; headers: Record<string, string> }>((done) => {
      const headers: Record<string, string> = {};
      const res = {
        statusCode: 200,
        setHeader: (k: string, v: string) => { headers[k.toLowerCase()] = v; },
        end(body: string) { done({ status: this.statusCode, body, headers }); },
      };
      handle({ url, method } as IncomingMessage, res as unknown as ServerResponse, () => done({ status: -1, body: '', headers }));
    });
    return { cli, logged, get };
  }
  const tenants = '[{"name":"weasel"}]';
  const map = JSON.stringify({ areas: [{ id: 'core.ops' }] });

  it('says why the list of tenants is an old one, beside the list', async () => {
    let broken = false;
    let at = 0;
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => at);
    const { get } = routesOver(async () => {
      if (broken) throw new Error('dyld: Library not loaded');
      return tenants;
    });
    expect((await get('/api/tenants')).headers[STALE_HEADER.toLowerCase()]).toBeUndefined();
    broken = true;
    at = FRESH_MS + 1;
    await get('/api/tenants');
    await new Promise((done) => setTimeout(done, 0));
    const stale = await get('/api/tenants');
    clock.mockRestore();
    expect(stale).toMatchObject({ status: 200, body: tenants });
    expect(decodeURIComponent(String(stale.headers[STALE_HEADER.toLowerCase()]))).toContain('Library not loaded');
  });

  it("asks the CLI for an area among the tenant's own only, and refuses one it could read as a flag", async () => {
    const { cli, get } = routesOver(async (args) => (args[0] === 'tenants' ? tenants : args[0] === 'map' ? map : '[]'));
    expect(await get('/api/t/weasel/area?id=core.ops')).toMatchObject({ status: 200, body: '[]' });
    expect(cli).toHaveBeenCalledWith(['defects', '--tenant', 'weasel', 'core.ops']);
    expect(await get('/api/t/weasel/area?id=--config')).toMatchObject({ status: 400 });
    expect(await get('/api/t/weasel/area?id=nope')).toMatchObject({ status: 400 });
    expect(cli.mock.calls.filter(([args]) => args[0] === 'defects')).toHaveLength(1);
  });

  it("streams a tenant's map, and runs skulkr fetch while a page watches", async () => {
    const started: string[][] = [];
    const stopped: string[][] = [];
    const cli = vi.fn(async (args: readonly string[]) => (args[0] === 'tenants' ? tenants : args[0] === 'map' ? map : ''));
    const handle = createRoutes({ cache: false, feed: { watch: () => ({ close: () => {} }), everyMs: 60_000 } }, cli, () => {},
      (args) => (started.push([...args]), { stop: () => stopped.push([...args]) }));
    const written: string[] = [];
    let close = () => {};
    const req = { url: '/api/t/weasel/events', method: 'GET', on: (_e: string, fn: () => void) => { close = fn; } } as unknown as IncomingMessage;
    const res = { writeHead: () => {}, write: (f: string) => (written.push(f), true) } as unknown as ServerResponse;
    handle(req, res, () => {});
    await vi.waitFor(() => expect(written.some((f) => f.startsWith('event: map'))).toBe(true));
    expect(started).toEqual([['fetch', '--tenant', 'weasel']]);
    close();
    expect(stopped).toEqual([['fetch', '--tenant', 'weasel']]);
  });

  it('pins or unpins an area by POST, then builds the map again before answering', async () => {
    const { cli, get } = routesOver(async (args) => (args[0] === 'tenants' ? tenants : args[0] === 'map' ? map : ''));
    expect(await get('/api/t/weasel/pin?id=core.ops&on=1', 'POST')).toMatchObject({ status: 200, body: '{"ok":true}' });
    const calls = cli.mock.calls.map(([args]) => args.join(' '));
    expect(calls.slice(calls.indexOf('pin --tenant weasel core.ops'))).toEqual(['pin --tenant weasel core.ops', 'map --tenant weasel --cached-jobs']);
    expect(await get('/api/t/weasel/pin?id=core.ops&on=0', 'POST')).toMatchObject({ status: 200 });
    expect(cli).toHaveBeenCalledWith(['unpin', '--tenant', 'weasel', 'core.ops']);
    expect(await get('/api/t/weasel/pin?id=core.ops&on=1')).toMatchObject({ status: 405 });
    expect(await get('/api/t/weasel/pin?id=nope&on=1', 'POST')).toMatchObject({ status: 400 });
    expect(await get('/api/t/weasel/map', 'POST')).toMatchObject({ status: 405 });
  });

  it('bumps an area in the delve or fix queue by POST, any area the CLI knows', async () => {
    const { cli, get } = routesOver(async (args) => (args[0] === 'tenants' ? tenants : args[0] === 'map' ? map : '{}'));
    expect(await get('/api/t/weasel/bump?id=labkit.clock&queue=delve', 'POST')).toMatchObject({ status: 200, body: '{"ok":true}' });
    expect(cli).toHaveBeenCalledWith(['saturate', '--tenant', 'weasel', 'bump', 'labkit.clock']);
    expect(await get('/api/t/weasel/bump?id=labkit.clock&queue=fix', 'POST')).toMatchObject({ status: 200 });
    expect(cli).toHaveBeenCalledWith(['saturate', '--tenant', 'weasel', 'bump', 'labkit.clock', '--fix']);
    expect(await get('/api/t/weasel/bump?id=labkit.clock&queue=delve')).toMatchObject({ status: 405 });
    expect(await get('/api/t/weasel/bump?id=labkit.clock&queue=other', 'POST')).toMatchObject({ status: 400 });
    expect(await get('/api/t/weasel/bump?id=--all&queue=fix', 'POST')).toMatchObject({ status: 400 });
    expect(await get('/api/t/weasel/bump?id=b&id=a&queue=fix', 'POST')).toMatchObject({ status: 200 });
    expect(cli).toHaveBeenCalledWith(['saturate', '--tenant', 'weasel', 'bump', 'b', 'a', '--fix']);
    await get('/api/t/weasel/bump?id=b&queue=fix&below=on', 'POST');
    expect(cli).toHaveBeenCalledWith(['saturate', '--tenant', 'weasel', 'bump', 'b', '--fix', '--below']);
    expect(await get('/api/t/weasel/bump?id=b&id=--all&queue=fix', 'POST')).toMatchObject({ status: 400 });
    expect(await get('/api/t/weasel/bump?queue=fix', 'POST')).toMatchObject({ status: 400 });
  });

  it('rules on defects by POST, answering once the CLI returns', async () => {
    const { cli, get } = routesOver(async (args) => (args[0] === 'tenants' ? tenants : '{}'));
    expect(await get('/api/t/weasel/rule?area=core.store&id=D14&id=D19&ruling=fix&why=the%20CSS%20way', 'POST')).toMatchObject({ status: 200, body: '{"ok":true}' });
    expect(cli).toHaveBeenCalledWith(['saturate', '--tenant', 'weasel', 'rule', 'core.store', 'D14', 'D19', 'fix', '--why', 'the CSS way']);
    expect(await get('/api/t/weasel/rule?area=core.store&id=D1&ruling=filed&why=later&in=docs%2FTODO.md', 'POST')).toMatchObject({ status: 200 });
    expect(cli).toHaveBeenCalledWith(['saturate', '--tenant', 'weasel', 'rule', 'core.store', 'D1', 'filed', '--why', 'later', '--in', 'docs/TODO.md']);
  });

  it('passes a why that starts with - or holds a newline as one argument', async () => {
    const { cli, get } = routesOver(async (args) => (args[0] === 'tenants' ? tenants : '{}'));
    const why = '--no-verify\nsecond line';
    expect(await get(`/api/t/weasel/rule?area=a&id=D1&ruling=dismiss&why=${encodeURIComponent(why)}`, 'POST')).toMatchObject({ status: 200 });
    expect(cli).toHaveBeenCalledWith(['saturate', '--tenant', 'weasel', 'rule', 'a', 'D1', 'dismiss', '--why', why]);
  });

  it('refuses a rule that is not a POST, or is badly shaped', async () => {
    const { get } = routesOver(async (args) => (args[0] === 'tenants' ? tenants : '{}'));
    const ok = 'area=a&id=D1&ruling=dismiss&why=x';
    expect(await get(`/api/t/weasel/rule?${ok}`)).toMatchObject({ status: 405 });
    for (const bad of ['id=D1&ruling=dismiss&why=x', 'area=-a&id=D1&ruling=dismiss&why=x', 'area=a&id=X1&ruling=dismiss&why=x', 'area=a&ruling=dismiss&why=x', 'area=a&id=D1&ruling=maybe&why=x', 'area=a&id=D1&ruling=dismiss&why=%20', 'area=a&id=D1&ruling=filed&why=x', 'area=a&id=D1&ruling=fixed&why=x']) {
      expect(await get(`/api/t/weasel/rule?${bad}`, 'POST'), bad).toMatchObject({ status: 400 });
    }
  });

  it("answers with the CLI's error when the ruling fails", async () => {
    const { get } = routesOver(async (args) => { if (args[0] === 'tenants') return tenants; throw new Error('core.store has no defect D99'); });
    const got = await get('/api/t/weasel/rule?area=core.store&id=D99&ruling=dismiss&why=x', 'POST');
    expect(got.status).toBeGreaterThanOrEqual(400);
    expect(got.body).toContain('core.store has no defect D99');
  });

  it('sets an area\'s priority, 1 to 5, or off by POST', async () => {
    const { cli, get } = routesOver(async (args) => (args[0] === 'tenants' ? tenants : args[0] === 'map' ? map : '{}'));
    expect(await get('/api/t/weasel/tier?id=labkit.clock&tier=off', 'POST')).toMatchObject({ status: 200, body: '{"ok":true}' });
    expect(cli).toHaveBeenCalledWith(['tier', '--tenant', 'weasel', 'labkit.clock', 'off']);
    expect(await get('/api/t/weasel/tier?id=labkit.clock&tier=2', 'POST')).toMatchObject({ status: 200 });
    expect(cli).toHaveBeenCalledWith(['tier', '--tenant', 'weasel', 'labkit.clock', '2']);
    expect(await get('/api/t/weasel/tier?id=labkit.clock&tier=6', 'POST')).toMatchObject({ status: 400 });
    expect(await get('/api/t/weasel/tier?id=-x&tier=off', 'POST')).toMatchObject({ status: 400 });
    expect(await get('/api/t/weasel/tier?id=labkit.clock&tier=off')).toMatchObject({ status: 405 });
  });

  it("reads a tenant's lanes, and sets them by POST", async () => {
    const lanes = '{"delves":2,"fixRuns":1,"delveRefill":true,"fixRefill":true}';
    const { cli, get } = routesOver(async (args) => (args[0] === 'tenants' ? tenants : args[0] === 'map' ? map : args.includes('lanes') ? `${lanes}\n` : '{}'));
    expect(await get('/api/t/weasel/lanes')).toMatchObject({ status: 200, body: lanes });
    expect(cli).toHaveBeenCalledWith(['saturate', '--tenant', 'weasel', 'lanes', '--json']);
    expect(await get('/api/t/weasel/lanes?fixRuns=3&delveRefill=off', 'POST')).toMatchObject({ status: 200 });
    expect(cli).toHaveBeenCalledWith(['saturate', '--tenant', 'weasel', 'lanes', '--fix-runs', '3', '--delve-refill', 'off', '--json']);
    expect(await get('/api/t/weasel/lanes?delveSources=codex', 'POST')).toMatchObject({ status: 400 });
    expect(await get('/api/t/weasel/lanes?fixRuns=-1', 'POST')).toMatchObject({ status: 400 });
    expect(await get('/api/t/weasel/lanes?fix=2', 'POST')).toMatchObject({ status: 400 });
    expect(await get('/api/t/weasel/lanes', 'POST')).toMatchObject({ status: 400 });
    expect(await get('/api/t/weasel/lanes', 'PUT')).toMatchObject({ status: 405 });
  });

  it("reads the machine's agents table, and sets a stage's row or delve's sources by POST", async () => {
    const table = '{"rows":[]}';
    const { cli, get } = routesOver(async (args) => (args[0] === 'tenants' ? tenants : args[0] === 'agents' ? `${table}\n` : '{}'));
    expect(await get('/api/agents')).toMatchObject({ status: 200, body: table });
    expect(cli).toHaveBeenCalledWith(['agents', '--json']);
    expect(await get('/api/agents?stage=fix&harness=codex&model=&effort=high', 'POST')).toMatchObject({ status: 200 });
    expect(cli).toHaveBeenCalledWith(['agents', 'set', 'fix', '--harness', 'codex', '--model', 'none', '--effort', 'high', '--json']);
    expect(await get('/api/agents?stage=delve&sources=claude%2Ccodex', 'POST')).toMatchObject({ status: 200 });
    expect(cli).toHaveBeenCalledWith(['agents', 'sources', 'claude', 'codex', '--json']);
    for (const bad of ['stage=fix', 'stage=-x&model=a', 'stage=fix&model=-x', 'stage=fix&model=two%20words', 'stage=fix&size=3', 'stage=fix&sources=codex', 'stage=delve&sources=codex&model=x', 'stage=delve&sources=-x']) {
      expect(await get(`/api/agents?${bad}`, 'POST'), bad).toMatchObject({ status: 400 });
    }
    expect(await get('/api/agents?account=%2FUsers%2Fx%2F.claude-pw', 'POST')).toMatchObject({ status: 200 });
    expect(cli).toHaveBeenCalledWith(['agents', 'account', '/Users/x/.claude-pw', '--json']);
    for (const bad of ['account=', 'account=-x', 'account=a%20b', 'account=pw&stage=fix']) expect(await get(`/api/agents?${bad}`, 'POST'), bad).toMatchObject({ status: 400 });
    expect(await get('/api/agents', 'PUT')).toMatchObject({ status: 405 });
  });

  it('clears rows by POST, on the machine route and a repository one', async () => {
    const { cli, get } = routesOver(async (args) => (args[0] === 'tenants' ? tenants : '{}'));
    expect(await get('/api/agents?unset=fix%2Creview', 'POST')).toMatchObject({ status: 200 });
    expect(cli).toHaveBeenCalledWith(['agents', 'unset', 'fix', 'review', '--json']);
    expect(await get('/api/t/weasel/agents?unset=delve', 'POST')).toMatchObject({ status: 200 });
    expect(cli).toHaveBeenCalledWith(['agents', '--tenant', 'weasel', 'unset', 'delve', '--json']);
    for (const bad of ['unset=', 'unset=-x', 'unset=fix&stage=fix', 'unset=fix&model=x']) {
      expect(await get(`/api/agents?${bad}`, 'POST'), bad).toMatchObject({ status: 400 });
    }
  });

  it("reads a repository's own agent rows, and sets them by POST, rebuilding its ledgers behind the answer", async () => {
    const table = '{"tenant":"weasel","rows":[]}';
    const { cli, get } = routesOver(async (args) => (args[0] === 'tenants' ? tenants : args[0] === 'agents' ? `${table}\n` : '{}'));
    const rebuilds = () => cli.mock.calls.filter(([args]) => args[0] === 'saturate').length;
    expect(await get('/api/t/weasel/agents')).toMatchObject({ status: 200, body: table });
    expect(cli).toHaveBeenCalledWith(['agents', '--tenant', 'weasel', '--json']);
    await settled();
    expect(rebuilds()).toBe(0);
    expect(await get('/api/t/weasel/agents?stage=delve&sources=claude', 'POST')).toMatchObject({ status: 200, body: table });
    expect(cli).toHaveBeenCalledWith(['agents', '--tenant', 'weasel', 'sources', 'claude', '--json']);
    await settled();
    expect(rebuilds()).toBe(1);
    expect(await get('/api/t/weasel/agents?stage=fix', 'POST')).toMatchObject({ status: 400 });
    expect(await get('/api/t/weasel/agents', 'PUT')).toMatchObject({ status: 405 });
  });

  it('refuses the agent rows of a tenant not registered, which would reach the machine table', async () => {
    const { cli, get } = routesOver(async (args) => (args[0] === 'tenants' ? '[]' : args[0] === 'config' ? '{"name":"alone"}' : '{}'));
    expect(await get('/api/t/alone/agents')).toMatchObject({ status: 404 });
    expect(await get('/api/t/alone/agents?stage=fix&model=opus', 'POST')).toMatchObject({ status: 404 });
    expect(cli.mock.calls.filter(([args]) => args[0] === 'agents')).toEqual([]);
  });

  it("reads each account's limits, and clears a hold by POST, answering the new listing", async () => {
    const listing = '{"accounts":[]}';
    const { cli, get } = routesOver(async (args) => (args[0] === 'quota' ? `${listing}\n` : '{}'));
    expect(await get('/api/quota')).toMatchObject({ status: 200, body: listing });
    expect(cli).toHaveBeenLastCalledWith(['quota', '--json']);
    expect(await get('/api/quota?resume=PW%20%40studio', 'POST')).toMatchObject({ status: 200, body: listing });
    expect(cli).toHaveBeenLastCalledWith(['quota', 'resume', 'PW @studio', '--json']);
    const calls = cli.mock.calls.length;
    for (const bad of ['', '?resume=', '?resume=--week', '?resume=PW&limit=9']) expect(await get(`/api/quota${bad}`, 'POST'), bad).toMatchObject({ status: 400 });
    expect(await get('/api/quota', 'PUT')).toMatchObject({ status: 405 });
    expect(cli.mock.calls).toHaveLength(calls);
  });

  it("answers with the CLI's error when the agents table refuses a row", async () => {
    const { get } = routesOver(async (args) => { if (args[0] === 'tenants') return tenants; throw new Error("codex needs `codex.prices['gpt-zz']`"); });
    const got = await get('/api/agents?stage=fix&harness=codex&model=gpt-zz', 'POST');
    expect(got.status).toBeGreaterThanOrEqual(400);
    expect(got.body).toContain("codex.prices['gpt-zz']");
  });

  it("reads a tenant's stop gates, and sets them by POST, rebuilding its ledgers", async () => {
    const gates = '{"unseen":1,"new":0.2,"off":["yield"]}';
    const { cli, get } = routesOver(async (args) => (args[0] === 'tenants' ? tenants : args[0] === 'map' ? map : args.includes('gates') ? `${gates}\n` : '{}'));
    expect(await get('/api/t/weasel/gates')).toMatchObject({ status: 200, body: gates });
    expect(cli).toHaveBeenCalledWith(['saturate', '--tenant', 'weasel', 'gates', '--json']);
    expect(await get('/api/t/weasel/gates?yield=on&new=0.15&price=3.5x', 'POST')).toMatchObject({ status: 200 });
    expect(cli).toHaveBeenCalledWith(['saturate', '--tenant', 'weasel', 'gates', '--yield', 'on', '--new', '0.15', '--price', '3.5x', '--json']);
    expect(cli).toHaveBeenCalledWith(['saturate', '--tenant', 'weasel', 'ls', '--json']);
    expect(await get('/api/t/weasel/gates?unset=seen%2Cper-delve', 'POST')).toMatchObject({ status: 200 });
    expect(cli).toHaveBeenCalledWith(['saturate', '--tenant', 'weasel', 'gates', '--unset', 'seen,per-delve', '--json']);
    expect(await get('/api/t/weasel/gates?unset=stop', 'POST')).toMatchObject({ status: 400 });
    expect(await get('/api/t/weasel/gates?need=off', 'POST')).toMatchObject({ status: 400 });
    expect(await get('/api/t/weasel/gates?price=3', 'POST')).toMatchObject({ status: 400 });
    expect(await get('/api/t/weasel/gates?stop=1', 'POST')).toMatchObject({ status: 400 });
    expect(await get('/api/t/weasel/gates', 'POST')).toMatchObject({ status: 400 });
  });

  it("reads the machine's gates table, and sets it by POST, rebuilding every tenant's ledgers", async () => {
    const table = '{"rows":[]}';
    const { cli, get } = routesOver(async (args) => (args[0] === 'tenants' ? tenants : args[0] === 'gates' ? `${table}\n` : '{}'));
    expect(await get('/api/gates')).toMatchObject({ status: 200, body: table });
    expect(cli).toHaveBeenCalledWith(['gates', '--json']);
    expect(await get('/api/gates?seen=on', 'POST')).toMatchObject({ status: 200 });
    expect(cli).toHaveBeenCalledWith(['gates', '--seen', 'on', '--json']);
    await settled();
    expect(cli).toHaveBeenCalledWith(['saturate', '--tenant', 'weasel', 'ls', '--json']);
    expect(await get('/api/gates', 'POST')).toMatchObject({ status: 400 });
    expect(await get('/api/gates', 'PUT')).toMatchObject({ status: 405 });
  });

  it("answers a tenant's saturation ledgers from the last build, and builds them again behind a bump's answer", async () => {
    let n = 0;
    const { cli, get } = routesOver(async (args) => (args[0] === 'tenants' ? tenants : args[0] === 'map' ? map : args[0] === 'saturate' && args.includes('ls') ? `{"n":${++n}}` : ''));
    const ls = () => cli.mock.calls.filter(([args]) => args[0] === 'saturate' && args.includes('ls')).length;
    expect(await get('/api/t/weasel/saturation')).toMatchObject({ status: 200, body: '{"n":1}' });
    expect(await get('/api/t/weasel/saturation')).toMatchObject({ body: '{"n":1}' });
    expect(ls()).toBe(1);
    await get('/api/t/weasel/bump?id=labkit.clock&queue=delve', 'POST');
    await settled();
    expect(await get('/api/t/weasel/saturation')).toMatchObject({ body: '{"n":2}' });
    expect(ls()).toBe(2);
  });

  it('lists idle ledgers summed up from their served tallies, serves them whole by id, and keeps a live one whole in the listing', async () => {
    const tally = { open: 0, fixing: 0, fixed: 0, landing: 0, closed: 1, question: 0, closedBy: { registry: 1 } };
    const whole = (id: string, running: unknown = null) => ({ id, area: id, distinct: 1, unseen: null, passes: [{ n: 1 }], fix: null, fixLandings: [], running,
      defects: [{ id: 'D1', registry: { status: 'fixed' } }], states: { D1: { state: 'closed', reason: 'registry', run: null, tile: 'fixed' } }, tally });
    const listing = JSON.stringify({ ledgers: [whole('a'), whole('b', { does: 'fix', jobs: [] })], queue: [] });
    const { get } = routesOver(async (args) => (args[0] === 'tenants' ? tenants : args[0] === 'map' ? map : args.includes('ls') ? listing : '{}'));
    const { ledgers } = JSON.parse((await get('/api/t/weasel/saturation')).body) as { ledgers: Record<string, unknown>[] };
    expect(ledgers[0]).toMatchObject({ id: 'a', counts: { found: 1, closed: 1, open: 0 }, tally, fixLastRun: null });
    expect(ledgers[0]).not.toHaveProperty('defects');
    expect(ledgers[0]).not.toHaveProperty('states');
    expect(ledgers[0]).not.toHaveProperty('passes');
    expect(ledgers[1]).toMatchObject({ id: 'b', defects: [{ id: 'D1' }], states: { D1: { state: 'closed' } }, counts: { closed: 1 } });
    expect(JSON.parse((await get('/api/t/weasel/ledger?id=b&id=nope&id=a')).body)).toMatchObject({ ledgers: [{ id: 'b' }, { id: 'a', passes: [{ n: 1 }] }] });
  });

  it('never keeps or serves a listing cut short, answering the last whole one with the failure beside it', async () => {
    let cut = false;
    const { get } = routesOver(async (args) => (args[0] === 'tenants' ? tenants : args[0] === 'map' ? map : args.includes('ls') ? (cut ? '{"ledgers":[{"id":"a' : '{"ledgers":[]}') : '{}'));
    expect(await get('/api/t/weasel/saturation')).toMatchObject({ status: 200, body: '{"ledgers":[]}' });
    cut = true;
    expect(await get('/api/t/weasel/bump?id=a&queue=delve', 'POST')).toMatchObject({ status: 200 });
    await settled();
    const after = await get('/api/t/weasel/saturation');
    expect(after).toMatchObject({ status: 200, body: '{"ledgers":[]}' });
    expect(after.headers[STALE_HEADER.toLowerCase()]).toMatch(/not%20whole%20JSON/);
  });

  it('skips a kept copy on disk that is not whole', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'skulkr-kept-'));
    const file = join(dir, 'saturation.json');
    writeFileSync(file, '{"ledgers":[{"id"');
    let finish: (text: string) => void = () => {};
    const kept = createKeptMap(() => new Promise<string>((done) => { finish = done; }), file, { whole: isWholeJson });
    const answer = kept();
    finish('{"ledgers":[]}');
    expect((await answer).text).toBe('{"ledgers":[]}');
    rmSync(dir, { recursive: true, force: true });
  });

  it('shares one defects run among the requests for an area made while it runs', async () => {
    let finish: (json: string) => void = () => {};
    const { cli, get } = routesOver((args) => (args[0] === 'defects' ? new Promise((done) => { finish = done; }) : Promise.resolve(args[0] === 'tenants' ? tenants : map)));
    const first = get('/api/t/weasel/area?id=core.ops');
    const second = get('/api/t/weasel/area?id=core.ops');
    await vi.waitFor(() => expect(cli.mock.calls.filter(([args]) => args[0] === 'defects')).toHaveLength(1));
    await new Promise((settle) => setTimeout(settle, 20));
    finish('[1]');
    expect((await first).body).toBe('[1]');
    expect((await second).body).toBe('[1]');
    expect(cli.mock.calls.filter(([args]) => args[0] === 'defects')).toHaveLength(1);
  });

  it("logs a CLI failure in full and answers only its error's line", async () => {
    const stderr = 'file:///x/bin/skulkr.mjs:9\n    throw e;\n    ^\n\nError: no area core.ops\n    at main (file:///x/bin/skulkr.mjs:9:5)';
    const { logged, get } = routesOver(async (args) => {
      if (args[0] === 'defects') throw new Error(stderr);
      return args[0] === 'tenants' ? tenants : map;
    });
    expect(await get('/api/t/weasel/area?id=core.ops')).toMatchObject({ status: 500, body: 'Error: no area core.ops' });
    expect(logged.join('\n')).toContain('at main (file:///x/bin/skulkr.mjs:9:5)');
  });
});

describe('createKeptMap', () => {
  it('answers the kept map at once, rebuilds it in the background once stale, and keeps it through a failed build', async () => {
    let clock = 0;
    let n = 0;
    let fail = false;
    const build = vi.fn(async () => {
      if (fail) throw new Error('onto is down');
      n += 1;
      return `map ${n}`;
    });
    const kept = createKeptMap(build, null, { freshMs: 5_000, now: () => clock });
    const text = async () => (await kept()).text;
    expect(await text()).toBe('map 1');
    clock = 1_000;
    expect(await text()).toBe('map 1');
    expect(build).toHaveBeenCalledTimes(1);
    clock = 10_000;
    expect(await text()).toBe('map 1');
    await vi.waitFor(() => expect(build).toHaveBeenCalledTimes(2));
    expect(await text()).toBe('map 2');
    fail = true;
    clock = 20_000;
    expect(await text()).toBe('map 2');
    await vi.waitFor(() => expect(build).toHaveBeenCalledTimes(3));
    expect(await text()).toBe('map 2');
  });

  it('answers the kept map with why the builds since it failed, until one succeeds', async () => {
    let clock = 0;
    let fail = false;
    const build = vi.fn(async () => {
      if (fail) throw new Error('map.mjs crashed');
      return 'map';
    });
    const kept = createKeptMap(build, null, { freshMs: 5_000, now: () => clock });
    expect(await kept()).toEqual({ text: 'map', error: null });
    fail = true;
    clock = 10_000;
    await kept();
    await vi.waitFor(() => expect(build).toHaveBeenCalledTimes(2));
    await vi.waitFor(async () => expect(await kept()).toEqual({ text: 'map', error: 'map.mjs crashed' }));
    fail = false;
    await vi.waitFor(() => expect(build).toHaveBeenCalledTimes(3));
    await vi.waitFor(async () => expect(await kept()).toEqual({ text: 'map', error: null }));
  });

  it('starts from the copy kept on disk, and writes each fresh build there', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'skulkr-kept-'));
    const file = join(dir, 'weasel', 'map.json');
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, 'map from disk');
    const kept = createKeptMap(async () => 'map fresh', file, { freshMs: 5_000, now: () => Date.now() + 60_000 });
    expect((await kept()).text).toBe('map from disk');
    await vi.waitFor(() => expect(readFileSync(file, 'utf8')).toBe('map fresh'));
    rmSync(dir, { recursive: true, force: true });
  });
});
