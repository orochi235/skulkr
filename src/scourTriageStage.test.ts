import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { liveScourOf } from './delveLive.mjs';
import { beforeAll, describe, expect, it } from 'vitest';
import { holderOf } from './delveLive.mjs';
import { ledgerDirOf, writeLedger } from './ledger.mjs';
import { historyPathOf } from './scourHistory.mjs';
import { scourStateDirOf } from './scourPaths.mjs';
import { rulingsFileOf } from './scourRulings.mjs';
import { parseTriageReply, triageArea, triageOutcomesOf, triageSpendOf } from './scourTriageStage.mjs';
import { askLines, askListIn, triageAskFileOf, triageStateOf } from './scourTriageWork.mjs';
import { project } from './scourTestKit.ts';

beforeAll(() => {
  Object.assign(process.env, { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' });
});

const todoText = '# TODO\n\n- **[agent] A seek back to before a voice first called\n  `setting.keep` still treats it as keeping state** (2026-12-01).\n';
const handed = { awaiting: ['D1'], unread: ['D2', 'D3', 'D4'], resolveCommit: (sha: string) => (sha === 'abc123' ? 'abc123'.padEnd(40, '0') : null), todoText };
const reply = (o: unknown) => `Here is my reply.\n${JSON.stringify(o)}\nDone.`;

describe('triageOutcomesOf', () => {
  it('tells symptoms of a shared cause, questions answered and forwarded, and questions raised apart', () => {
    const got = {
      rulings: [{ ids: ['D1', 'D5', 'D6'], ruling: 'fix' }, { ids: ['D2'], ruling: 'dismiss' }, { ids: ['D7'], ruling: 'fix' }, { ids: ['D8', 'D9'], ruling: 'dismiss' }],
      ask: [{ ids: ['D3', 'D10'] }],
    };
    expect(triageOutcomesOf(got, ['D1', 'D2', 'D3', 'D4'])).toEqual({ symptoms: 3, causes: 1, answered: 2, forwarded: 1, raised: 1 });
  });
});

describe('parseTriageReply', () => {
  it('reads a good reply, and lists what it left out', () => {
    const got = parseTriageReply(reply({ rulings: [{ ids: ['D2', 'D3'], ruling: 'fix', why: 'one owner' }, { ids: ['D1'], ruling: 'fixed', why: 'done', in: 'abc123' }], ask: [], read: [] }), handed);
    expect(got.rulings).toHaveLength(2);
    expect(got.left).toEqual(['D4']);
    expect((got.rulings[1] as { in?: string }).in).toBe('abc123'.padEnd(40, '0'));
  });

  it('takes a filed ruling naming words an entry of the to-do file holds, across its line break and bold marks', () => {
    for (const where of ['A seek back to before a voice first called `setting.keep`', 'docs/TODO.md:4: "A seek back to before a voice"', '[agent] A seek back to before']) {
      const got = parseTriageReply(reply({ rulings: [{ ids: ['D1'], ruling: 'filed', why: 'already filed' }].map((g) => ({ ...g, in: where })) }), handed);
      expect(got.rulings[0]).toMatchObject({ ids: ['D1'], ruling: 'filed', in: expect.stringMatching(/^docs\/TODO\.md: .*A seek back to before/) });
    }
  });

  it('refuses a filed ruling where the project keeps no to-do file', () => {
    expect(() => parseTriageReply(reply({ rulings: [{ ids: ['D1'], ruling: 'filed', why: 'x', in: 'A seek back to before a voice' }] }), { ...handed, todoText: null })).toThrow(/holds no entry/);
  });

  it('finds the JSON past braces in the prose around it', () => {
    const text = `I read \`f() { return {a}; }\` first.\n${JSON.stringify({ rulings: [], ask: [], read: ['D2'] })}\nThat is all {really}.`;
    expect(parseTriageReply(text, handed).read).toEqual(['D2']);
  });

  it.each([
    ['no JSON at all', 'I could not decide.', /no JSON object/],
    ['an id not handed in', reply({ rulings: [{ ids: ['D9'], ruling: 'fix', why: 'x' }] }), /D9 was not handed in/],
    ['an id twice', reply({ rulings: [{ ids: ['D2'], ruling: 'fix', why: 'x' }], read: ['D2'] }), /D2 appears twice/],
    ['a filed naming no entry', reply({ rulings: [{ ids: ['D2'], ruling: 'filed', why: 'x' }] }), /names no docs\/TODO.md entry/],
    ['a filed whose words the to-do file lacks', reply({ rulings: [{ ids: ['D2'], ruling: 'filed', why: 'x', in: 'A brand new entry to write' }] }), /holds no entry with those words/],
    ['a filed naming too few words to pick one entry', reply({ rulings: [{ ids: ['D2'], ruling: 'filed', why: 'x', in: 'seek back' }] }), /holds no entry/],
    ['an unknown ruling', reply({ rulings: [{ ids: ['D2'], ruling: 'maybe', why: 'x' }] }), /not maybe/],
    ['a fixed with no commit', reply({ rulings: [{ ids: ['D1'], ruling: 'fixed', why: 'x' }] }), /names no commit/],
    ['a fixed naming a commit the repository lacks', reply({ rulings: [{ ids: ['D1'], ruling: 'fixed', why: 'x', in: 'fff' }] }), /no commit fff/],
    ['an awaiting id marked read', reply({ read: ['D1'] }), /D1 awaits a ruling/],
    ['an empty why', reply({ rulings: [{ ids: ['D2'], ruling: 'dismiss', why: ' ' }] }), /no why/],
    ['an ask with no why', reply({ ask: [{ ids: ['D2'], unsettled: 'x' }] }), /no why/],
    ['an ask that does not say why no rule settles it', reply({ ask: [{ ids: ['D2'], why: 'product behavior' }] }), /unsettled/],
  ])('refuses %s', (_, text, message) => {
    expect(() => parseTriageReply(text, handed)).toThrow(message);
    expect(() => parseTriageReply(text, handed)).toThrow(/^triage reply: /);
  });
});

const setUp = () => {
  const { cfg, git, root } = project();
  const cfgWithFile = cfg;
  const defect = (k: number) => ({ id: `D${k}`, claim: `claim ${k}`, where: `src/x.ts:${k}`, cause: `cause ${k}`, sightings: [1] });
  const ledger = { area: 'src', commit: git('rev-parse', 'main'), files: ['src/x.ts'], occasions: [{}], defects: [1, 2, 3].map(defect) };
  writeLedger(cfg, ledger);
  const prompts: string[] = [];
  const run = (answer: unknown) => (_cfg: unknown, stage: string, prompt: string, { cwd }: { cwd: string }) => {
    prompts.push(prompt);
    expect(stage).toBe('triage');
    expect(existsSync(join(cwd, 'src', 'x.ts'))).toBe(true);
    return { reply: typeof answer === 'string' ? answer : reply(answer), record: { costUsd: 0.42 }, costUsd: 0.42 };
  };
  return { cfg: cfgWithFile, git, root, ledger, prompts, run };
};

describe('triageArea', () => {
  it('records a reply: rulings in one commit, read marks, the ask list, history, usage, and no tree left', async () => {
    const { cfg, git, root, ledger, run, prompts } = setUp();
    const before = Number(git('rev-list', '--count', 'HEAD'));
    const got = await triageArea(cfg, root, 'src', () => {}, { run: run({ rulings: [{ ids: ['D1', 'D2'], ruling: 'fix', why: 'one owner for both' }], ask: [], read: [] }) });
    expect(got).toMatchObject({ run: 1, rulings: 2, read: 0, ask: 0, left: 1, usd: 0.42 });
    expect(Number(git('rev-list', '--count', 'HEAD'))).toBe(before + 1);
    expect(git('log', '-1', '--format=%s')).toMatch(/^triage src: /);
    expect(readFileSync(join(root, rulingsFileOf(cfg)), 'utf8').trim().split('\n')).toHaveLength(2);
    expect(JSON.parse(readFileSync(triageAskFileOf(cfg), 'utf8'))[`src@${ledger.commit}`].attempted).toEqual(['D3']);
    const last = readFileSync(historyPathOf(cfg), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).at(-1);
    expect(last).toMatchObject({ kind: 'triage', run: 1, area: 'src', rulings: 2, read: 0, ask: 0, forwarded: 0, raised: 0, usd: 0.42 });
    expect(readFileSync(join(scourStateDirOf(cfg), 'usage.jsonl'), 'utf8')).toContain('"stage":"triage"');
    expect(git('worktree', 'list').split('\n')).toHaveLength(1);
    expect(holderOf(cfg, 'src')).toBeNull();
    expect(prompts[0]).toContain('claim 1');
    expect(prompts[0]).toContain('cause 2');
    // The built-in brief: rule by the instructions file's rules first, file against the to-do file, say why an ask stands.
    expect(prompts[0]).toContain('Rule first; asking is the exception. Read `CLAUDE.md` whole');
    expect(prompts[0]).toContain('`docs/TODO.md`, already holds an entry');
    expect(prompts[0]).not.toMatch(/\{\{\w+\}\}/);
  });

  it("says what it was handed on its live record, for the page's own triage figures", async () => {
    const { cfg, root, run } = setUp();
    let live: ReturnType<typeof liveScourOf> = null;
    const answer = run({ rulings: [], ask: [], read: ['D1', 'D2', 'D3'] });
    await triageArea(cfg, root, 'src', () => {}, { run: (...args: Parameters<typeof answer>) => { live = liveScourOf(cfg, 'src'); return answer(...args); } });
    expect(live).toMatchObject({ does: 'triage', triage: { awaiting: 0, unread: 3, ids: { awaiting: [], unread: ['D1', 'D2', 'D3'] } } });
  });

  it('shows its job at work, with what the model said and read, and leaves no job behind', async () => {
    const { cfg, root, run } = setUp();
    let live: ReturnType<typeof liveScourOf> = null;
    const answer = run({ rulings: [], ask: [], read: ['D1', 'D2', 'D3'] });
    await triageArea(cfg, root, 'src', () => {}, { run: ((c: unknown, stage: string, prompt: string, opts: { logFile: string }) => {
      writeFileSync(opts.logFile, 'onto: progress 0/2\nskulkr: says: Reading the rules first.\nskulkr: reads src/a.ts\nonto: progress 1/2\n');
      live = liveScourOf(cfg, 'src');
      return (answer as (...args: unknown[]) => unknown)(c, stage, prompt, opts);
    }) as never });
    expect(live!.jobs).toMatchObject([{ key: 'triage', step: 'reading', progress: { done: 1, of: 2 }, recent: ['says: Reading the rules first.', 'reads src/a.ts'] }]);
    expect(live!.log.join('\n')).toMatch(/triage #\d+ src: 0 awaiting a ruling, 3 unread/);
    expect(existsSync(join(ledgerDirOf(cfg, 'src'), 'jobs', 'triage'))).toBe(false);
  });

  it('files against an entry the to-do file holds at the triaged commit, and refuses one it does not', async () => {
    const { cfg, git, root, run } = setUp();
    mkdirSync(join(root, 'docs'), { recursive: true });
    writeFileSync(join(root, 'docs', 'TODO.md'), todoText);
    git('add', 'docs/TODO.md');
    git('commit', '--quiet', '-m', 'todo');
    await expect(triageArea(cfg, root, 'src', () => {}, { run: run({ rulings: [{ ids: ['D1'], ruling: 'filed', why: 'x', in: 'An entry nobody has written yet' }] }) })).rejects.toThrow(/holds no entry/);
    const got = await triageArea(cfg, root, 'src', () => {}, { run: run({ rulings: [{ ids: ['D1'], ruling: 'filed', why: 'the entry covers it', in: 'docs/TODO.md: A seek back to before a voice first called' }] }) });
    expect(got).toMatchObject({ rulings: 1 });
    const line = JSON.parse(readFileSync(join(root, rulingsFileOf(cfg)), 'utf8').trim());
    expect(line).toMatchObject({ id: 'D1', ruling: 'filed', in: 'docs/TODO.md: A seek back to before a voice first called' });
    const last = readFileSync(historyPathOf(cfg), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).at(-1);
    expect(last).toMatchObject({ kind: 'triage', filed: 1, rulings: 1 });
  });

  it('marks read, and puts asks on the list', async () => {
    const { cfg, root, run } = setUp();
    const got = await triageArea(cfg, root, 'src', () => {}, { run: run({ rulings: [], ask: [{ ids: ['D3'], why: 'pick a tolerance', unsettled: 'a tolerance nobody stated' }], read: ['D1', 'D2'] }) });
    expect(got).toMatchObject({ run: 1, rulings: 0, read: 2, ask: 1, left: 0 });
    expect(askListIn(cfg, root)).toMatchObject([{ ids: ['D3'], why: 'pick a tolerance', unsettled: 'a tolerance nobody stated' }]);
    expect(askLines(askListIn(cfg, root))).toEqual(['triage asks a person:', '  src D3: pick a tolerance', '    no rule settles it: a tolerance nobody stated']);
    expect(await triageArea(cfg, root, 'src', () => {}, { run: () => { throw new Error('ran'); } })).toBeNull();
  });

  it('records nothing from a bad reply, and leaves no tree or lease', async () => {
    const { cfg, git, root, run } = setUp();
    const before = git('rev-parse', 'HEAD');
    await expect(triageArea(cfg, root, 'src', () => {}, { run: run({ rulings: [{ ids: ['D2'], ruling: 'fix', why: 'x' }], read: ['D2'] }) })).rejects.toThrow(/appears twice/);
    expect(git('rev-parse', 'HEAD')).toBe(before);
    expect(existsSync(join(root, rulingsFileOf(cfg)))).toBe(false);
    expect(git('worktree', 'list').split('\n')).toHaveLength(1);
    expect(holderOf(cfg, 'src')).toBeNull();
    const last = readFileSync(historyPathOf(cfg), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).at(-1);
    expect(last).toMatchObject({ kind: 'triage', area: 'src', rulings: 0, usd: 0.42 });
    expect(last.failed).toMatch(/appears twice/);
  });

  it("runs no model while git's index stays locked, and names the lock", async () => {
    const { cfg, root, ledger, run, prompts } = setUp();
    writeLedger(cfg, { ...ledger, defects: ledger.defects.map((d) => (d.id === 'D1' ? { ...d, size: 'design' } : d)) });
    const lock = join(root, '.git', 'index.lock');
    writeFileSync(lock, '');
    await expect(triageArea(cfg, root, 'src', () => {}, { run: run({ read: ['D1'] }), lockWaitsMs: [5] })).rejects.toThrow(/index\.lock.*before running the model/s);
    expect(prompts).toEqual([]);
    expect(triageStateOf(cfg)[`src@${ledger.commit}`]?.failed).toBeUndefined();
    expect(existsSync(lock)).toBe(true);
    const last = readFileSync(historyPathOf(cfg), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).at(-1);
    expect(last).toMatchObject({ kind: 'triage', area: 'src', rulings: 0, usd: 0, failed: expect.stringContaining('index.lock') });
    expect(holderOf(cfg, 'src')).toBeNull();
  });

  it('waits out a lock that lets go before the model runs, and one taken as it answers', async () => {
    const { cfg, root, run } = setUp();
    const lock = join(root, '.git', 'index.lock');
    writeFileSync(lock, '');
    setTimeout(() => rmSync(lock), 30);
    const answer = run({ rulings: [{ ids: ['D1'], ruling: 'fix', why: 'x' }], read: ['D2', 'D3'] });
    // Another process's lock, since the rulings commit waits without giving up this one's thread.
    const got = await triageArea(cfg, root, 'src', () => {}, {
      lockWaitsMs: [100, 400, 2000, 4000],
      run: (...args: Parameters<typeof answer>) => {
        expect(existsSync(lock)).toBe(false);
        writeFileSync(lock, '');
        spawn('sh', ['-c', 'sleep 0.3; rm "$0"', lock], { stdio: 'ignore' });
        return answer(...args);
      },
    });
    expect(got).toMatchObject({ rulings: 1, read: 2 });
  });

  it('counts a job that recorded nothing against all it was handed, so neither the drain nor a fixer waits on it for good', async () => {
    const { cfg, root, ledger, run } = setUp();
    writeLedger(cfg, { ...ledger, defects: ledger.defects.map((d) => (d.id === 'D1' ? { ...d, size: 'design' } : d)) });
    await expect(triageArea(cfg, root, 'src', () => {}, { run: run('no reply') })).rejects.toThrow(/no JSON object/);
    expect(triageStateOf(cfg)[`src@${ledger.commit}`].failed).toEqual({ D1: 1, D2: 1, D3: 1 });
  });

  it('removes its tree and ends its model when a stop signal comes mid-job', async () => {
    const { cfg, git, root } = setUp();
    let stop = () => {};
    let killed = false;
    await expect(triageArea(cfg, root, 'src', () => {}, {
      onStop: (cleanup: () => void) => { stop = cleanup; return () => {}; },
      run: (_c: unknown, _s: string, _p: string, { onChild }: { onChild?: (c: { kill: () => void }) => void }) => {
        if (!onChild) throw new Error("no onChild");
        onChild({ kill: () => { killed = true; } });
        stop();
        expect(git('worktree', 'list').split('\n')).toHaveLength(1);
        return { reply: 'no reply', record: {}, costUsd: 0 };
      },
    })).rejects.toThrow(/no JSON object/);
    expect(killed).toBe(true);
  });

  it('runs nothing where nothing waits', async () => {
    const { cfg, root } = setUp();
    expect(await triageArea(cfg, root, 'nowhere', () => {}, { run: () => { throw new Error('ran'); } })).toBeNull();
  });
});

describe('triageSpendOf', () => {
  it("sums the triage jobs' cost from usage.jsonl, leaving other stages out, and none without the file", () => {
    const { cfg } = project();
    expect(triageSpendOf(cfg)).toBe(0);
    mkdirSync(scourStateDirOf(cfg), { recursive: true });
    const lines = [{ stage: 'triage', area: 'a', costUsd: 0.5 }, { stage: 'fix', area: 'a', costUsd: 9 }, { stage: 'triage', area: 'b', costUsd: 0.25 }, { stage: 'triage', area: 'c' }];
    writeFileSync(join(scourStateDirOf(cfg), 'usage.jsonl'), `${lines.map((l) => JSON.stringify(l)).join('\n')}\nnot json\n`);
    expect(triageSpendOf(cfg)).toBe(0.75);
  });
});
