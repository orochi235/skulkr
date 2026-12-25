import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { drainFixQueue, fixHoldsOf, fixQueueLines, fixQueueOf, requireFixable, setFixHold, writeFixQueue } from './scourFixQueue.mjs';
import { scourStateDirOf } from './scourPaths.mjs';
import { cutOf, drainCut, holdDrain, liveDrainOf as liveDrainOfKind, spawnScour, withRunFirst, writeCut } from './scourCut.mjs';

const fixRunOf = (cfg: object) => cutOf(cfg, 'fix');
const writeFixRun = (cfg: object, ids: string[]) => writeCut(cfg, 'fix', ids);
const liveDrainOf = (cfg: object) => liveDrainOfKind(cfg, 'fix');

describe("the fix queue's cut", () => {
  const dirs: string[] = [];
  afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });
  const cfgIn = () => {
    const state = mkdtempSync(join(tmpdir(), 'skulkr-cut-'));
    dirs.push(state);
    return { state, file: join(state, 'config.mjs'), record: { dir: '.skulkr' }, saturate: { spotFix: 'run', stopSeen: 5 } };
  };

  it('puts the areas above the cut first, in its order, marked run', () => {
    const rows = ['a', 'b', 'c', 'd'].map((area) => ({ area, running: false }));
    expect(withRunFirst(rows, ['c', 'a']).map((r) => `${r.area}${'run' in r ? '*' : ''}`)).toEqual(['c*', 'a*', 'b', 'd']);
  });

  it('draws the cut under the live and run rows, at the top when there are none', () => {
    const rows = [
      { area: 'x', running: true, done: 0, batches: 1, open: null },
      { area: 'a', running: false, run: true, open: 3, batches: 1 },
      { area: 'b', running: false, open: 2, batches: 1 },
    ];
    expect(fixQueueLines(rows).findIndex((l: string) => l.startsWith('── cut'))).toBe(3);
    expect(fixQueueLines(rows.slice(2)).findIndex((l: string) => l.startsWith('── cut'))).toBe(1);
  });

  it('counts a job a signal ended as done, so the drain ends after it', async () => {
    const cfg = cfgIn();
    let above = ['a'];
    const child = { exitCode: null as number | null, signalCode: null as string | null, leased: false };
    const done = drainCut(cfg, 'fix', {
      above: () => above, live: () => (child.leased && !child.signalCode ? ['a'] : []), putBack: () => {}, lanes: () => 2, refill: () => false, say: () => {}, label: 'fix queue', logOf: (id: string) => id, pollMs: 1,
      start: async () => { above = []; child.leased = true; setTimeout(() => { child.signalCode = 'SIGTERM'; }, 5); return child; },
    });
    await expect(done).resolves.toBeUndefined();
  });

  it('tries a job that died before its lease once more, and drains on when it starts', async () => {
    const cfg = cfgIn();
    let above = ['a', 'b'];
    const said: string[] = [];
    const leased = new Set<string>();
    let tries = 0;
    const done = drainCut(cfg, 'fix', {
      above: () => above, live: () => [...leased], putBack: (id: string) => { above = [id, ...above]; }, lanes: () => 1, refill: () => true,
      say: (l: string) => said.push(l), label: 'fix queue', logOf: (id: string) => join(cfg.state, `${id}.log`), pollMs: 1,
      start: async (id: string) => {
        above = above.filter((x) => x !== id);
        if (id === 'a' && tries++ === 0) return { exitCode: 1, signalCode: null };
        const child = { exitCode: null as number | null, signalCode: null };
        leased.add(id);
        setTimeout(() => { leased.delete(id); child.exitCode = 0; }, 5);
        return child;
      },
    });
    await expect(done).resolves.toBeUndefined();
    expect(tries).toBe(2);
    expect(said).toEqual(["fix queue: a's job died before it started (exit 1); put it back, trying again in 0s"]);
  });

  it('prepares once before a burst of starts, filling every free lane without preparing again', async () => {
    const cfg = cfgIn();
    let above = ['a', 'b', 'c'];
    const events: string[] = [];
    const leased = new Set<string>();
    const done = drainCut(cfg, 'fix', {
      above: () => above, live: () => [...leased], putBack: () => {}, lanes: () => 3, refill: () => true, say: () => {}, label: 'fix queue',
      logOf: (id: string) => id, pollMs: 1,
      prepare: async () => { events.push('prepare'); },
      start: async (id: string) => {
        events.push(id);
        above = above.filter((x) => x !== id);
        const child = { exitCode: null as number | null, signalCode: null };
        leased.add(id);
        setTimeout(() => { leased.delete(id); child.exitCode = 0; }, 20);
        return child;
      },
    });
    await expect(done).resolves.toBeUndefined();
    expect(events).toEqual(['prepare', 'a', 'b', 'c']);
  });

  it("marks each job a drain starts as a drain's, and hands it the drain's --account", async () => {
    const cfg = cfgIn();
    const seen = join(cfg.state, 'seen.json');
    writeFileSync(cfg.file, `import { writeFileSync } from 'node:fs';\nwriteFileSync(${JSON.stringify(seen)}, JSON.stringify({ drain: process.env.SKULKR_DRAIN, argv: process.argv.slice(2) }));\nprocess.exit(0);\n`);
    const started = async (claude: object) => {
      const child = spawnScour({ ...cfg, claude }, cfg.state, ['fix', 'a'], join(cfg.state, 'log'));
      await new Promise((done) => child.on('exit', done));
      return JSON.parse(readFileSync(seen, 'utf8'));
    };
    expect(await started({ configDir: '/u/.claude-start', fixed: false })).toEqual({ drain: '1', argv: ['scour', 'fix', 'a', '--config', cfg.file] });
    expect((await started({ configDir: '/u/.claude-pw', fixed: true })).argv).toEqual(['scour', 'fix', 'a', '--account', '/u/.claude-pw', '--config', cfg.file]);
  }, 20_000);

  it('records the live drain and lets it go', () => {
    const cfg = cfgIn();
    expect(liveDrainOf(cfg)).toBeNull();
    const release = holdDrain(cfg, 'fix');
    expect(liveDrainOf(cfg)).toBe(process.pid);
    release();
    expect(liveDrainOf(cfg)).toBeNull();
  });

  it('refuses to hold the drain while another live process holds it', () => {
    const cfg = cfgIn();
    mkdirSync(scourStateDirOf(cfg), { recursive: true });
    writeFileSync(join(scourStateDirOf(cfg), 'fix-drain.json'), JSON.stringify({ pid: process.ppid, at: new Date().toISOString() }));
    expect(() => holdDrain(cfg, 'fix')).toThrow(`a fix drain is already running (pid ${process.ppid})`);
    expect(liveDrainOf(cfg)).toBe(process.ppid);
  });

  it('reads a drain recorded before this boot as dead, though its pid now answers', () => {
    const cfg = cfgIn();
    mkdirSync(scourStateDirOf(cfg), { recursive: true });
    writeFileSync(join(scourStateDirOf(cfg), 'fix-drain.json'), JSON.stringify({ pid: process.pid, at: '2000-01-01T00:00:00Z' }));
    expect(liveDrainOf(cfg)).toBeNull();
  });

  it('puts an area back and stops when its fix run dies before it starts', async () => {
    const cfg = { ...cfgIn(), file: '/nonexistent/config.mjs' };
    writeFixQueue(cfg, ['a', 'b']);
    writeFixRun(cfg, ['b']);
    const said: string[] = [];
    await expect(drainFixQueue(cfg, { liveFixes: () => [], landing: () => false, holds: () => true, root: cfg.state, say: (l: string) => said.push(l), pollMs: 1 }))
      .rejects.toThrow(/died before it started/);
    expect(fixQueueOf(cfg)).toEqual(['b', 'a']);
    expect(fixRunOf(cfg)).toEqual(['b']);
    expect(liveDrainOf(cfg)).toBeNull();
  });

  it('ends at once with nothing above the cut, leaving the queue, and prunes areas no longer queued', async () => {
    const cfg = cfgIn();
    writeFixQueue(cfg, ['a', 'b']);
    writeFixRun(cfg, ['gone']);
    const said: string[] = [];
    await drainFixQueue(cfg, { liveFixes: () => [], landing: () => false, holds: () => true, root: cfg.state, say: (l: string) => said.push(l), pollMs: 1 });
    expect(fixQueueOf(cfg)).toEqual(['a', 'b']);
    expect(fixRunOf(cfg)).toEqual([]);
    expect(said).toEqual([]);
    expect(liveDrainOf(cfg)).toBeNull();
  });

  it('fixes an area its delve paused for a spot fix by hand whole, and lets its hold go', async () => {
    const base = { ...cfgIn(), file: '/nonexistent/config.mjs' };
    const cfg = { ...base, saturate: { ...base.saturate, spotFix: 'hand' } };
    mkdirSync(join(scourStateDirOf(cfg), 'a'), { recursive: true });
    writeFileSync(join(scourStateDirOf(cfg), 'a', 'ledger.json'), JSON.stringify({ area: 'a', occasions: [], defects: [{ id: 'D4', sightings: [1, 2, 3, 4, 5] }] }));
    setFixHold(cfg, 'a', 'D4');
    writeFixQueue(cfg, ['a']);
    writeFixRun(cfg, ['a']);
    const said: string[] = [];
    await expect(drainFixQueue(cfg, { liveFixes: () => [], landing: () => false, holds: () => true, pool: () => ['a'], root: cfg.state, say: (l: string) => said.push(l), pollMs: 1 }))
      .rejects.toThrow(/died before it started/);
    expect(said[0]).toMatch(/^fix queue: started a \(/);
    expect(fixHoldsOf(cfg)).toEqual({});
  });

  it('pools a small area with the areas a guided drive on it would, as one run, and puts them all back when it dies', async () => {
    const cfg = { ...cfgIn(), file: '/nonexistent/config.mjs' };
    writeFixQueue(cfg, ['b', 'c', 'd']);
    writeFixRun(cfg, ['b']);
    const said: string[] = [];
    await expect(drainFixQueue(cfg, { liveFixes: () => [], landing: () => false, holds: () => true, pool: () => ['b', 'c'], root: cfg.state, say: (l: string) => said.push(l), pollMs: 1 }))
      .rejects.toThrow(/died before it started/);
    expect(said[0]).toMatch(/^fix queue: started b pooled with c \(/);
    expect(fixQueueOf(cfg).slice(0, 2)).toEqual(['b', 'c']);
  });

  it('keeps set-aside ledgers off the fix queue', () => {
    const cfg = cfgIn();
    for (const [id, area] of [['a', 'a'], ['a.0123456789', 'a']]) {
      mkdirSync(join(scourStateDirOf(cfg), id), { recursive: true });
      writeFileSync(join(scourStateDirOf(cfg), id, 'ledger.json'), JSON.stringify({ area, occasions: [], defects: [] }));
    }
    writeFixQueue(cfg, ['a.0123456789', 'a']);
    expect(fixQueueOf(cfg)).toEqual(['a']);
    expect(() => requireFixable(cfg, ['a', 'a.0123456789'])).toThrow(/a\.0123456789 is a set-aside ledger/);
    expect(() => requireFixable(cfg, ['a'])).not.toThrow();
  });
});
