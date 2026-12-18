import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { JOB_IN } from './config.mjs';
import { reply, serve } from './lmstudioTestKit.ts';
import { proveShell } from './jobs.mjs';
import { localScourConfigOf } from './saturate.mjs';
import { scanReport } from './scanReport.mjs';
import { scourScan } from './scourScan.mjs';
import { project } from './scourTestKit.ts';

type Answer = string | object;
type Answers = { match?: Answer; verify?: Answer; prove?: Answer; usage?: object; hold?: (cwd: string) => Promise<void> | void };
const CLAIMS = ['x is never used', 'y overflows past ten', 'zeta listener leaks'];
const verdicts = (o: Record<string, string>) => ({ verdicts: Object.entries(o).map(([id, verdict]) => ({ id, verdict, why: `why ${id}` })) });

/** A runner that answers the match, verify, and prove jobs, noting each one's task, shell, and prompt. */
const judging = (answers: Answers) => {
  const jobs: { step: string; task: string; shell: string; prompt: string }[] = [];
  const run = async (job: { to: string; task: string; shell: string }, { cwd }: { cwd: string }) => {
    const step = /match\d$/.test(job.task) ? 'match' : /verify$/.test(job.task) ? 'verify' : 'prove';
    const file = { match: 'ledger-match.md', verify: 'verify.md', prove: 'prove.md' }[step]!;
    jobs.push({ step, task: job.task, shell: job.shell, prompt: readFileSync(join(cwd, JOB_IN, 'src', file), 'utf8') });
    await answers.hold?.(cwd);
    mkdirSync(job.to, { recursive: true });
    writeFileSync(join(job.to, 'started'), '');
    writeFileSync(join(job.to, 'exit'), '0');
    const answer = answers[step as 'match'] ?? '';
    writeFileSync(join(job.to, 'claude.json'), JSON.stringify({
      type: 'result', is_error: false, result: typeof answer === 'string' ? answer : JSON.stringify(answer), total_cost_usd: 0.5,
      modelUsage: { 'claude-opus-5-5': {} }, ...(answers.usage ? { usage: answers.usage } : {}),
    }));
    return { status: 0 };
  };
  return { run, unavailableNodes: () => new Set(), jobs: () => [], ran: jobs, steps: () => jobs.map((j) => j.step) };
};

const defect = (n: number, claim: string, at: number) => ({ id: `D${n}`, claim, where: 'src/x.ts:1', severity: 'low', firstOccasion: at, sightings: [at], sources: {} });
/** A project whose area `src` has a landed ledger at its first commit, then one more commit; and a server whose passes find `claims`. */
const judged = async (answers: Answers, { claims = CLAIMS, landed = true, unread = false } = {}) => {
  const { root, cfg, git } = project();
  const save = (msg: string) => { git('add', '.'); git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', msg); };
  if (unread) {
    // A second file, over the bundle budget, so it goes alone, and the server refuses it.
    writeFileSync(join(root, 'src/big.ts'), 'export const big = 1;\n'.repeat(200));
    save('big');
  }
  const commit = git('rev-parse', 'HEAD');
  const at = join(root, '.skulkr/scour/src', commit.slice(0, 10));
  const ledger = {
    area: 'src', commit, files: ['src/x.ts', ...(unread ? ['src/big.ts'] : [])], lines: 1, spotFixes: [{ after: 1, from: commit, to: 'b'.repeat(40) }],
    occasions: [{ n: 1, source: 'claude', costUsd: 1 }, { n: 2, source: 'claude', costUsd: 1 }],
    defects: [defect(1, 'x is unused', 1), { ...defect(2, 'x is mistyped', 1), ...(unread ? { where: 'src/big.ts:3' } : {}) }, defect(3, 'found later', 2), defect(4, 'no defect at all', 1)],
  };
  if (landed) {
    mkdirSync(at, { recursive: true });
    writeFileSync(join(at, 'ledger.json'), JSON.stringify(ledger));
    // The registry says what became of each defect, which the key is made from.
    const dir = join(root, '.skulkr/defects');
    mkdirSync(dir, { recursive: true });
    const line = (id: string, status: string) => JSON.stringify({ id: `src#${id}`, area: 'src', status, claim: id, sightings: [{ ledger: `src@${commit.slice(0, 10)}`, defect: id }] });
    writeFileSync(join(dir, 'src.jsonl'), `${[line('D1', 'fixed'), line('D2', 'fixed'), line('D3', 'fixed'), line('D4', 'dismissed')].join('\n')}\n`);
  }
  writeFileSync(join(root, 'src/later.ts'), 'export const later = 1;\n');
  save('later');
  let asked = 0;
  const text = `${claims.map((c) => `## ${c}\n- where: src/x.ts:1\n- scenario: detail of ${c}\n- severity: low\n\n`).join('')}<!-- done: ${claims.length} findings -->`;
  const { lm } = await serve((res, body, req) => {
    if (req.method === 'GET') res.end(JSON.stringify({ data: [{ id: 'm' }] }));
    else if (unread && body.messages[0].content.includes('### `src/big.ts`')) { res.statusCode = 400; res.end('{"error":"greater than the context length"}'); }
    else { asked += 1; res.end(reply(text, { prompt: 2000 })); }
  });
  const runner = judging(answers);
  const said: string[] = [];
  const scan = (args: object, over: object = {}) => scourScan({ ...localScourConfigOf(cfg, args, {}), runner: 'local', lmstudio: { ...cfg.lmstudio, ...lm, passes: 2, ...(unread ? { bundleTokens: 200 } : {}) }, ...over }, runner, root, 'src', args, (l: string) => said.push(l));
  return { scan, root, cfg, git, commit, runner, said, asked: () => asked, ledgerFile: join(at, 'ledger.json') };
};
const MATCH = { sightings: [{ finding: 0, defect: 'D1' }, { finding: 1, defect: 'D4' }], new: [{ finding: 2, claim: CLAIMS[2], where: 'src/x.ts:1', severity: 'low' }] };

describe('scour scan --score', () => {
  it('grades the leads against the landed ledger, at its commit, and leaves every ledger as it was', async () => {
    const s = await judged({ match: MATCH });
    const held = join(s.cfg.state, 'scour/src');
    mkdirSync(held, { recursive: true });
    writeFileSync(join(held, 'ledger.json'), '{"own":1}');
    const landed = readFileSync(s.ledgerFile, 'utf8');
    const r = await s.scan({ score: true });
    expect(r).toMatchObject({ commit: s.commit, files: ['src/x.ts'] });
    expect(r.score).toMatchObject({ keyTotal: 2, keyHit: ['D1'], dismissedHit: ['D4'], unmatched: [{ claim: CLAIMS[2] }] });
    expect(r.leads.map((l: any) => l.matched)).toEqual([['D1'], ['D4'], 'new']);
    expect(s.runner.steps()).toEqual(['match']);
    expect(readFileSync(s.ledgerFile, 'utf8')).toBe(landed);
    expect(readFileSync(join(held, 'ledger.json'), 'utf8')).toBe('{"own":1}');
    expect(readdirSync(join(s.cfg.state, 'scour'))).toEqual(['src']);
    expect(readdirSync(held)).toEqual(['ledger.json']);
    expect(execFileSync('git', ['worktree', 'list'], { cwd: s.root, encoding: 'utf8' })).not.toContain('-scan-');
    expect(s.git('status', '--porcelain', '--', '.skulkr', 'src')).toBe('');
  });

  it('sets apart a miss in a file no pass read', async () => {
    const s = await judged({ match: { sightings: [], new: CLAIMS.map((claim, finding) => ({ finding, claim, where: 'src/x.ts:1', severity: 'low' })) } }, { unread: true });
    const r = await s.scan({ score: true });
    expect(r.unread).toEqual(['src/big.ts']);
    expect(r.score.unread).toEqual(['D2']);
    const text = readFileSync(join(r.dir, 'report.md'), 'utf8');
    expect(text).toContain('Found 0 of the 2 defects known to be in this code; 1 of the misses is in a file no pass read.');
    expect(text).toContain('- D2: x is mistyped (in a file no pass read)');
  });

  it('adds defects checked by hand to the key', async () => {
    const s = await judged({ match: { ...MATCH, sightings: [...MATCH.sightings, { finding: 0, defect: 'D3' }] } });
    expect((await s.scan({ score: true, key: ['D3'] })).score).toMatchObject({ keyTotal: 3, keyHit: ['D1', 'D3'] });
  });

  it('refuses a key or an area the ledgers lack before it sends anything', async () => {
    const s = await judged({});
    await expect(s.scan({ score: true, key: ['D3', 'D9'] })).rejects.toThrow(/D9/);
    await expect(s.scan({ score: true, at: 'HEAD' })).rejects.toThrow(/no landed ledger/);
    const none = await judged({}, { landed: false });
    await expect(none.scan({ score: true })).rejects.toThrow(/no landed ledger/);
    expect(s.asked() + none.asked()).toBe(0);
  });

  it('keeps the scan when the matcher gives no usable answer', async () => {
    const s = await judged({ match: 'no idea' });
    const r = await s.scan({ score: true });
    expect(r.leads).toHaveLength(3);
    expect(r.errors).toEqual([expect.stringMatching(/^score: /)]);
    expect(r.costUsd).toBe(1);
    expect(readFileSync(join(r.dir, 'report.md'), 'utf8')).toMatch(/score: .*no usable answer/);
  });
});

describe('scour scan --verify', () => {
  it('has Claude rule each lead once, told neither what the ledger holds nor how many passes found it', async () => {
    const s = await judged({ match: MATCH, verify: verdicts({ L1: 'confirmed', L2: 'rejected' }) });
    const r = await s.scan({ score: true, verify: true });
    expect(s.runner.steps()).toEqual(['match', 'verify']);
    expect(r.leads.map((l: any) => [l.id, l.verdict])).toEqual([['L1', 'confirmed'], ['L2', 'rejected'], ['L3', 'unresolved']]);
    expect(r.leads[0].why).toBe('why L1');
    const { prompt, shell } = s.runner.ran[1];
    expect(prompt).toContain(CLAIMS[0]);
    expect(prompt).toContain(`detail of ${CLAIMS[0]}`);
    expect(prompt).not.toMatch(/\bD\d+\b|\bpass(es)? \d|\d passes/);
    expect(shell).toContain('--max-budget-usd 3');
    expect(JSON.parse(readFileSync(join(r.dir, 'verdicts.json'), 'utf8')).verdicts.L1).toEqual({ verdict: 'confirmed', why: 'why L1' });
  });

  it('leaves a lead unresolved on a verdict it does not know, and every lead on a reply that is no JSON', async () => {
    const odd = await judged({ verify: verdicts({ L1: 'probably', L2: 'confirmed', L3: 'rejected' }) });
    expect((await odd.scan({ verify: true })).leads.map((l: any) => l.verdict)).toEqual(['unresolved', 'confirmed', 'rejected']);
    const mute = await judged({ verify: 'I could not say.' });
    const r = await mute.scan({ verify: true });
    expect(r.leads.map((l: any) => l.verdict)).toEqual(['unresolved', 'unresolved', 'unresolved']);
    expect(r.errors).toEqual([expect.stringMatching(/^verify: /)]);
    expect(mute.runner.steps()).toEqual(['verify']);
  });

  it('does not go on to prove leads when verifying them failed', async () => {
    const s = await judged({ verify: 'I could not say.', prove: verdicts({ L1: 'confirmed' }) });
    const r = await s.scan({ verify: true, prove: true });
    expect(s.runner.steps()).toEqual(['verify']);
    expect(r.errors).toEqual([expect.stringMatching(/^verify: /), expect.stringMatching(/^prove: not run/)]);
  });

  it('proves only what verifying left unresolved, and takes no rejection from a test', async () => {
    const s = await judged({ verify: verdicts({ L1: 'confirmed', L2: 'unresolved', L3: 'unresolved' }), prove: verdicts({ L2: 'confirmed', L3: 'rejected' }) });
    const r = await s.scan({ verify: true, prove: true });
    expect(s.runner.steps()).toEqual(['verify', 'prove']);
    const { prompt, shell } = s.runner.ran[1];
    expect(prompt).not.toContain(CLAIMS[0]);
    expect(prompt).toContain(CLAIMS[1]);
    expect(shell).toContain('--max-budget-usd 5');
    expect(r.leads.map((l: any) => l.verdict)).toEqual(['confirmed', 'confirmed', 'unresolved']);
    expect(r.costUsd).toBe(1);
  });

  it("keeps the verifier's reason for a lead the prover leaves out", async () => {
    const s = await judged({ verify: verdicts({ L1: 'unresolved', L2: 'unresolved', L3: 'rejected' }), prove: verdicts({ L2: 'confirmed' }) });
    const r = await s.scan({ verify: true, prove: true });
    expect(r.leads.map((l: any) => [l.verdict, l.why])).toEqual([['unresolved', 'why L1'], ['confirmed', 'why L2'], ['rejected', 'why L3']]);
  });

  it("gives the reading's time, without the judging's", async () => {
    const before: number[] = [];
    const secondsIn = (dir: string) => JSON.parse(readFileSync(join(dir, 'leads.json'), 'utf8')).seconds;
    const s = await judged({
      verify: verdicts({ L1: 'confirmed' }),
      hold: () => {
        const at = join(s.cfg.state, 'scan/src');
        before.push(secondsIn(join(at, readdirSync(at)[0])));
      },
    });
    const r = await s.scan({ verify: true });
    expect(secondsIn(r.dir)).toBe(before[0]);
  });

  it('removes the worktree a scan killed outright left, and no live scan\'s', async () => {
    const s = await judged({ verify: verdicts({ L1: 'confirmed' }) });
    const { pid: dead } = spawnSync('true');
    const tree = (pid: number) => join(s.root, '.worktrees', `${s.cfg.naming.prefix}-scan-src-${pid}-2026-12-17T22-00-00-000Z`);
    for (const pid of [dead, process.pid]) s.git('worktree', 'add', '--detach', tree(pid), 'HEAD');
    await s.scan({ verify: true });
    expect([dead, process.pid].map((pid) => existsSync(tree(pid)))).toEqual([false, true]);
  });

  it('leaves the worktree of another scan of the same area alone', async () => {
    let second: Promise<any> | undefined;
    const kept: boolean[] = [];
    const s = await judged({
      verify: verdicts({ L1: 'confirmed' }),
      // The second scan judges, start to finish, while the first's verify job runs.
      hold: async (cwd) => {
        if (second) return;
        second = s.scan({ verify: true });
        await second;
        kept.push(existsSync(join(cwd, JOB_IN, 'src', 'verify.md')));
      },
    });
    await s.scan({ verify: true });
    await second;
    expect(kept).toEqual([true]);
    expect(new Set(s.runner.ran.map((j) => j.task)).size).toBe(2);
    expect(execFileSync('git', ['worktree', 'list'], { cwd: s.root, encoding: 'utf8' })).not.toContain('-scan-');
  });

  it('starts no job when there are no leads', async () => {
    const s = await judged({}, { claims: [] });
    const r = await s.scan({ score: true, verify: true, prove: true });
    expect(s.runner.steps()).toEqual([]);
    expect(r.score).toMatchObject({ keyTotal: 2, keyHit: [] });
  });

  it('stops after a job that shows metered usage, unless told to run on', async () => {
    const usage = { input_tokens: 1, output_tokens: 1, cache_creation: { ephemeral_5m_input_tokens: 9, ephemeral_1h_input_tokens: 0 }, cache_creation_input_tokens: 9 };
    const answers = { match: MATCH, verify: verdicts({ L1: 'confirmed' }), usage };
    const s = await judged(answers);
    const r = await s.scan({ score: true, verify: true });
    expect(s.runner.steps()).toEqual(['match']);
    expect(r.errors).toEqual([expect.stringMatching(/metered/)]);
    const on = await judged(answers);
    await on.scan({ score: true, verify: true, metered: true });
    expect(on.runner.steps()).toEqual(['match', 'verify']);
  });
});

it('reports what was hit, missed, and wrong, and what it cost', () => {
  const lead = (n: number, claim: string, passes: number[], more: object) => ({ id: `L${n}`, claim, where: `src/x.ts:${n}`, body: 'body', severity: 'low', file: 'src/x.ts', line: n, passes, claims: [claim], why: `why ${n}`, ...more });
  const text = scanReport({
    area: 'src', model: 'm', commit: 'c'.repeat(40), files: ['src/x.ts'], bundles: [{}], passes: 3, seconds: 600, outputTokens: 24000, tokensPerSecond: 40, dropped: [], failures: [], prompts: [], unread: [], waiting: 0,
    costUsd: 1.5, errors: [],
    score: {
      ledger: 'src@cccccccccc', keyIds: ['D1', 'D2'], keyTotal: 2, keyHit: ['D1'], confirmedHit: ['D1', 'D3'], dismissedHit: ['D4'], unresolvedHit: [], duplicateHit: [], unmatched: [], unread: [],
      claims: { D1: 'one', D2: 'two', D3: 'three', D4: 'four' },
    },
    leads: [
      lead(1, 'uno', [1, 2, 3], { matched: ['D1'], verdict: 'confirmed' }), lead(2, 'tres', [1], { matched: ['D3'], verdict: 'unresolved' }),
      lead(3, 'quattro', [2], { matched: ['D4'], verdict: 'rejected' }), lead(4, 'novel', [1, 3], { matched: 'new', verdict: 'confirmed', proved: true }),
      lead(5, 'wrong', [2], { matched: 'new', verdict: 'rejected' }),
    ],
  });
  expect(text.slice(0, text.indexOf('## Leads'))).toMatchInlineSnapshot(`
    "# Scan of src

    m read 1 files at \`cccccccccc\` in 1 bundles, 3 passes each: 10.0 min, 24000 tokens written at 40 a second. 5 leads, 0 findings dropped, 0 passes failed.

    ## Judged

    Claude spent $1.50, matching included: $0.75 for each of 2 confirmed leads.

    | Passes that found it | Leads | Hits | Confirmed | False alarms |
    |---|---|---|---|---|
    | 1 | 3 | 0 | 0 | 2 |
    | 2 | 1 | 0 | 1 | 0 |
    | 3 | 1 | 1 | 1 | 0 |

    ## Against src@cccccccccc

    Found 1 of the 2 defects known to be in this code. 2 leads match nothing in the ledger: 1 confirmed, 1 rejected, 0 unresolved.

    **Hits:**

    - D1: one (L1)

    **Misses:**

    - D2: two

    **Defects the ledger first saw in later code:**

    - D3: three (L2)

    **Dismissed defects reported again:**

    - D4: four (L3)

    "
  `);
  expect(text).toContain('Confirmed by a test: why 4');
  expect(text).toContain('Matches D1 (one)');
});

it('readies a tree and runs the prover, with no verify and nothing handed back', () => {
  const { cfg } = project();
  const shell = proveShell({ ...cfg, runner: 'local', checks: { ...cfg.checks, verify: { command: 'CHECK' } } }, 'src', 5, 2);
  expect(shell).toContain(`${JOB_IN}/src/prove.md`);
  expect(shell).toContain('FROZEN_TREE');
  expect(shell).not.toMatch(/CHECK\b|fix\.mbox|verify\.exit/);
});
