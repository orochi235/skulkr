import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ServerResponse } from 'node:http';
import { describe, expect, it } from 'vitest';
import { delta, reply, serve } from './lmstudioTestKit.ts';
import { saturateArgsOf, saturateCommand } from './saturate.mjs';
import { scourScan } from './scourScan.mjs';
import { fakeRunner, project } from './scourTestKit.ts';

const finding = (claim: string, where = 'src/x.ts:1') => `## ${claim}\n- where: ${where}\n- scenario: s\n- severity: low\n\n`;
const done = (...claims: string[]) => reply(`${claims.map((c) => finding(c)).join('')}<!-- done: ${claims.length} findings -->`, { prompt: 2000 });

/** A project, and a server offering `m` that answers its nth completion (from 1) with `answer`. */
const scanning = async (answer: (n: number, res: ServerResponse, prompt: string) => void, settings: object = {}, context?: number) => {
  const { root, cfg, git } = project();
  let n = 0;
  const { lm, server } = await serve((res, body, req) => {
    if (req.method === 'GET') res.end(JSON.stringify({ data: [{ id: 'm', loaded_context_length: context }] }));
    else answer(++n, res, body.messages[0].content);
  });
  const runner = fakeRunner([]);
  const said: string[] = [];
  const scan = (args: object = {}) => scourScan({ ...cfg, lmstudio: { ...cfg.lmstudio, ...lm, ...settings } }, runner, root, 'src', args, (l: string) => said.push(l));
  return { scan, cfg, root, git, said, runner, server, lm, asked: () => n };
};
const resultsOf = (cfg: { state: string }) => {
  const at = join(cfg.state, 'scan', 'src');
  return readdirSync(at).map((d) => join(at, d));
};

describe('scourScan', () => {
  it('reads the area three times and writes its leads, starting no job and touching no ledger', async () => {
    const prompts: string[] = [];
    const s = await scanning((n, res, prompt) => { prompts.push(prompt); res.end(done(...(n === 2 ? ['x is never used', 'y overflows'] : ['x is never used']))); });
    const r = await s.scan();
    expect(prompts).toHaveLength(3);
    expect(prompts[0]).toContain('### `src/x.ts`\n1| export const x = 1;');
    expect(prompts[0]).not.toMatch(/\{\{/);
    expect(r.leads.map((l: any) => [l.id, l.claim, l.passes])).toEqual([['L1', 'x is never used', [1, 2, 3]], ['L2', 'y overflows', [2]]]);
    expect(r).toMatchObject({ commit: s.git('rev-parse', 'HEAD'), files: ['src/x.ts'], failures: [], dropped: [], outputTokens: 15 });
    expect(resultsOf(s.cfg)).toEqual([r.dir]);
    expect(readdirSync(r.dir).sort()).toEqual(['bundle-1.md', 'leads.json', 'reply-1-1.md', 'reply-1-2.md', 'reply-1-3.md', 'report.md']);
    expect(JSON.parse(readFileSync(join(r.dir, 'leads.json'), 'utf8')).leads).toEqual(r.leads);
    expect(s.runner.tasks).toEqual([]);
    expect(existsSync(join(s.cfg.state, 'scour'))).toBe(false);
    expect(s.git('status', '--porcelain')).toBe('');
    expect(r.prompts).toEqual([1, 2, 3].map((pass) => ({ bundle: 1, pass, read: 2000, estimated: expect.any(Number) })));
    expect(readFileSync(join(r.dir, 'report.md'), 'utf8')).toMatch(/## Prompts\n\n- pass 1, bundle 1: 2000 tokens read, \d+ estimated\n/);
    expect(s.said).toContainEqual(expect.stringMatching(/^scan src: pass 2\/3, bundle 1\/1: 2 findings, 0 dropped, [\d.]+ min, \d+ tokens\/s/));
  });

  it('counts a finding cited outside the area as dropped', async () => {
    const s = await scanning((_n, res) => res.end(reply(`${finding('far', 'lib/y.ts:3')}<!-- done: 1 findings -->`, { prompt: 2000 })));
    const r = await s.scan({ passes: 1 });
    expect(r.leads).toEqual([]);
    expect(r.dropped).toEqual([{ bundle: 1, pass: 1, claim: 'far', where: 'lib/y.ts:3', why: 'cites no file of the area' }]);
  });

  it('asks once more for a reply with no closing line, then counts it failed', async () => {
    const cut = reply(finding('half'), { prompt: 2000 });
    const once = await scanning((n, res) => res.end(n === 1 ? cut : done('whole')));
    expect((await once.scan({ passes: 1 })).leads.map((l: any) => l.claim)).toEqual(['whole']);
    const twice = await scanning((n, res) => res.end(n <= 2 ? cut : done('whole')));
    const r = await twice.scan({ passes: 2 });
    expect(twice.asked()).toBe(3);
    expect(r.failures).toEqual([{ bundle: 1, pass: 1, kind: 'unfinished', message: expect.any(String) }]);
    expect(r.leads.map((l: any) => l.passes)).toEqual([[2]]);
  });

  it('keeps the other passes when one fails', async () => {
    const s = await scanning((n, res) => { if (n === 2) { res.statusCode = 500; res.end('{"error":"boom"}'); } else res.end(done('x')); });
    const r = await s.scan();
    expect(r.failures).toEqual([{ bundle: 1, pass: 2, kind: 'http', message: expect.stringContaining('boom') }]);
    expect(r.leads.map((l: any) => l.passes)).toEqual([[1, 3]]);
    expect(readFileSync(join(r.dir, 'report.md'), 'utf8')).toMatch(/pass 2.*boom/);
  });

  it('keeps what finished when the server quits halfway', async () => {
    const s = await scanning((n, res) => {
      if (n === 1) res.end(done('x'));
      else { res.write(delta({ content: '## half' })); setTimeout(() => { s.server.close(); s.server.closeAllConnections(); }, 10); }
    });
    const r = await s.scan();
    expect(r.leads.map((l: any) => l.passes)).toEqual([[1]]);
    expect(r.failures.map((f: any) => [f.pass, f.kind])).toEqual([[2, 'down'], [3, 'down']]);
  });

  it('sends nothing when the server is off or lacks the model', async () => {
    const other = await scanning((_n, res) => res.end(done()), { model: 'other' });
    await expect(other.scan()).rejects.toMatchObject({ kind: 'model' });
    expect(other.asked()).toBe(0);
    expect(existsSync(join(other.cfg.state, 'scan'))).toBe(false);
    const off = await scanning((_n, res) => res.end(done()));
    await new Promise((closed) => off.server.close(closed));
    await expect(off.scan()).rejects.toMatchObject({ kind: 'down' });
  });

  it("sends no bundle estimated over the loaded model's context", async () => {
    const s = await scanning((_n, res) => res.end(done('x')), {}, 100);
    await expect(s.scan()).rejects.toThrow(/context of 100 tokens/);
    expect(s.asked()).toBe(0);
    const { failures } = JSON.parse(readFileSync(join(resultsOf(s.cfg)[0], 'leads.json'), 'utf8'));
    expect(failures.map((f: any) => [f.pass, f.kind])).toEqual([[1, 'context'], [2, 'context'], [3, 'context']]);
  });

  it('sends a bundle whose prompt did not fit once, and one whose reply ran long again', async () => {
    const prompt = await scanning((_n, res) => { res.statusCode = 400; res.end('{"error":"greater than the context length"}'); });
    await expect(prompt.scan()).rejects.toThrow(/every pass failed/);
    expect(prompt.asked()).toBe(1);
    const { failures } = JSON.parse(readFileSync(join(resultsOf(prompt.cfg)[0], 'leads.json'), 'utf8'));
    expect(failures.map((f: any) => [f.pass, f.kind])).toEqual([[1, 'context'], [2, 'context'], [3, 'context']]);
    expect(failures[1].message).toMatch(/^not sent again: /);
    const long = await scanning((n, res) => res.end(n === 1 ? delta({ content: 'x' }, 'length') : done('x')));
    expect((await long.scan()).leads.map((l: any) => l.passes)).toEqual([[2, 3]]);
  });

  it('names the files no pass read', async () => {
    const s = await scanning((_n, res, prompt) => {
      if (prompt.includes('### `src/big.ts`')) { res.statusCode = 400; res.end('{"error":"greater than the context length"}'); } else res.end(done('x is never used'));
    }, { bundleTokens: 200 });
    writeFileSync(join(s.root, 'src/big.ts'), 'export const big = 1;\n'.repeat(200));
    s.git('add', '.');
    s.git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'big');
    const r = await s.scan({ passes: 1 });
    expect(r.bundles).toHaveLength(2);
    expect(r.unread).toEqual(['src/big.ts']);
    expect(readFileSync(join(r.dir, 'report.md'), 'utf8')).toContain('No pass read `src/big.ts`.');
  });

  it('writes its leads after each pass, so a stopped scan keeps them merged', async () => {
    const seen: any[] = [];
    const s = await scanning((n, res) => {
      if (n > 1) {
        const [dir] = resultsOf(s.cfg);
        seen.push(JSON.parse(readFileSync(join(dir, 'leads.json'), 'utf8')), readFileSync(join(dir, 'report.md'), 'utf8'));
      }
      res.end(done('x'));
    });
    const r = await s.scan({ passes: 2 });
    expect(seen[0]).toMatchObject({ leads: [{ claim: 'x', passes: [1] }], waiting: 1 });
    expect(seen[1]).toContain('1 of 2 reads had not finished when this was written.');
    expect(r.waiting).toBe(0);
    expect(readFileSync(join(r.dir, 'report.md'), 'utf8')).not.toContain('had not finished');
  });

  it('succeeds with no leads when nothing is found', async () => {
    const s = await scanning((_n, res) => res.end(done()));
    const r = await s.scan();
    expect(r).toMatchObject({ leads: [], failures: [] });
    expect(readFileSync(join(r.dir, 'report.md'), 'utf8')).toContain('No leads.');
  });

  it('fails when every pass failed, keeping its directory', async () => {
    const s = await scanning((_n, res) => { res.statusCode = 500; res.end('{"error":"boom"}'); });
    await expect(s.scan()).rejects.toThrow(/every pass failed.*boom/);
    expect(existsSync(join(resultsOf(s.cfg)[0], 'report.md'))).toBe(true);
  });

  it('never has more requests open than `concurrency`', async () => {
    let open = 0;
    let most = 0;
    const s = await scanning((_n, res) => { most = Math.max(most, ++open); setTimeout(() => { open -= 1; res.end(done('x')); }, 20); }, { concurrency: 2 });
    await s.scan({ passes: 5 });
    expect(most).toBe(2);
  });

  it('runs as `scour scan`, its flags refused elsewhere', async () => {
    const s = await scanning((_n, res) => res.end(done('x')));
    const cfg = { ...s.cfg, lmstudio: { ...s.cfg.lmstudio, ...s.lm } };
    const r = await saturateCommand(cfg, s.runner, s.root, ['scan', 'src', '--passes', '1'], () => {});
    expect(r.leads).toHaveLength(1);
    for (const flag of [['--score'], ['--verify'], ['--prove'], ['--key', 'D1']]) expect(() => saturateArgsOf(cfg, ['delve', 'src', ...flag])).toThrow(/only for `scour scan`/);
    expect(() => saturateArgsOf(cfg, ['scan', 'src', '--prove'])).toThrow(/--verify/);
    expect(() => saturateArgsOf(cfg, ['scan', 'src', '--key', 'D1'])).toThrow(/--score/);
    expect(saturateArgsOf(cfg, ['scan', 'src', '--score', '--key', 'D1, D2', '--verify', '--prove'])).toMatchObject({ score: true, verify: true, prove: true, key: ['D1', 'D2'] });
  });
});
