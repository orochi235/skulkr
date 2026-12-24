import { describe, expect, it } from 'vitest';
import { cardedIn, clockPrefFor, clockWordsOf, fixPhaseOf, liveInOrder, liveStatsOf, pillOf, ridersOf, fixStatsOf, withSpotShelf, jobLinesOf, stepSinceOf, stepWordsOf, tallyText, timedLines } from './RunRow';
import type { ListedLedger, SaturationLedger, ScourJob, ScourLive } from './saturation.types';
import { passKeyParts } from './PassPill';

describe('jobLinesOf', () => {
  it("lists each job's recent lines newest first, led by its key", () => {
    const job = (key: string, recent?: string[]) => ({ key, step: 'fix', at: null, line: null, progress: null, recent }) as ScourJob;
    expect(jobLinesOf([job('b1', ['says: one', 'commit 1/8 for D4: two']), job('b2')])).toEqual([
      'b1        commit 1/8 for D4: two',
      'b1        says: one',
    ]);
  });
});

describe('the clock span', () => {
  const live = (jobs: Partial<ScourJob>[], log: string[] = []) => ({ since: '2026-11-26T09:00:00.000Z', jobs, log }) as unknown as ScourLive;

  it("counts a step from its newest job's start, else the last pass's log line, else the run's", () => {
    expect(stepSinceOf(live([{ started: '2026-11-26T10:00:00.000Z' }, { started: '2026-11-26T10:05:00.000Z' }, {}]))).toBe('2026-11-26T10:05:00.000Z');
    expect(stepSinceOf(live([], ['2026-11-26T09:30:00.000Z 1/40 claude: 2 findings']))).toBe('2026-11-26T09:30:00.000Z');
    expect(stepSinceOf(live([]))).toBe('2026-11-26T09:00:00.000Z');
    expect(stepSinceOf(live([{ started: '2026-11-26T08:00:00.000Z' }]))).toBe('2026-11-26T09:00:00.000Z');
    expect(stepSinceOf(live([{ started: '2026-11-26T10:05:00.000Z' }], ['2026-11-26T10:20:00.000Z gate: test:batch passed']), true)).toBe('2026-11-26T10:20:00.000Z');
  });

  it('names the clock for what it counts: a fix\'s run or batch, a delve or its pass', () => {
    expect(clockWordsOf('run', 'fix')[0]).toBe('run');
    expect(clockWordsOf('step', 'fix')[0]).toBe('batch');
    expect(clockWordsOf('run', 'delve')[0]).toBe('delve');
    expect(clockWordsOf('step', 'delve')[0]).toBe('pass');
    expect(clockWordsOf('run', 'triage')[0]).toBe('triage');
    expect(clockWordsOf('step', 'land')[0]).toBe('step');
    expect(['delve', 'fix', 'spot', 'guided', 'land', null].map(clockPrefFor)).toEqual(['saturation.clockDelve', 'saturation.clockFix', 'saturation.clockFix', 'saturation.clockFix', 'saturation.clockLand', 'saturation.clockDelve']);
  });
});

describe('timedLines', () => {
  it('leads each of the last lines, newest first, with its local HH:MM', () => {
    const at = (h: number, m: number) => new Date(2026, 10, 26, h, m, 30).toISOString();
    const log = [`${at(10, 0)} saturate a at c: 3 files`, `${at(10, 4)} 1/40 claude: 2 findings`, `${at(9, 9)} 2/40 claude: 3 findings`, `${at(23, 19)} 3/40 claude: 1 findings`];
    expect(timedLines(log)).toEqual(['23:19  3/40 claude: 1 findings', '09:09  2/40 claude: 3 findings', '10:04  1/40 claude: 2 findings']);
    expect(timedLines(['nonsense line'])).toEqual(['       line']);
  });
});

describe('passKeyParts', () => {
  it("splits a delve job's key into its pass number and source, and keeps any other key whole", () => {
    expect(passKeyParts('07-claude')).toEqual({ index: '07', name: 'claude' });
    expect(passKeyParts('12-codex')).toEqual({ index: '12', name: 'codex' });
    expect(passKeyParts('b3')).toEqual({ index: '3', name: 'batch', nameFirst: true });
    expect(passKeyParts('match')).toEqual({ index: null, name: 'match' });
  });
});

describe('stepWordsOf and tallyText', () => {
  const job = (step: string | null, fleet?: string) => ({ key: 'b1', step, at: null, line: null, progress: null, ...(fleet ? { fleet } : {}) });
  it('names a fix batch step in words, its verify on the fleet where it went there', () => {
    expect([job(null), job('fix'), job('verify'), job('verify-fix-gui', 'weasel-verify-gui-1'), job('repair-2'), job('review')].map(stepWordsOf))
      .toEqual(['starting', 'fixing', 'verifying', 'verifying on fleet', 'repairing 2', 'review']);
  });
  it('says a job a usage limit holds is waiting, and when it resets', () => {
    expect(stepWordsOf({ ...job('review'), limitedUntil: new Date(2026, 11, 21, 16, 1).toISOString() })).toBe('waiting on the usage limit, resets Mon 4:01 PM');
  });
  it('writes a tally with its failures, and nothing without one', () => {
    expect(tallyText('tests', { done: 24, total: 1812, failed: 1 })).toBe('tests 24/1,812, 1 failed');
    expect(tallyText('checks', { done: 2, total: 2 })).toBe('checks 2/2');
    expect(tallyText('tests', undefined)).toBe('');
  });
});

describe('fixStatsOf', () => {
  it("counts each status the shelf shows, over every run, in its key's order, checking as verifying, leaving out one none has", () => {
    const statuses = {
      D1: { status: 'fixing', run: 3, branch: null, stage: 'analyzing' }, D2: { status: 'fixing', run: 3, branch: null, stage: 'checking' },
      D3: { status: 'fixing', run: 3, branch: null, stage: 'checking' }, D4: { status: 'fixed', run: 1, branch: 'a', verified: true },
      D5: { status: 'not a defect', run: 2, branch: null }, D6: { status: 'unread', run: 3, branch: 'b' },
      D7: { status: 'question', run: 2, branch: null }, D9: { status: 'fixed', run: 1, branch: 'c' },
    };
    const batches = [{ n: 1, defects: ['D1', 'D2', 'D3', 'D8'].map((id) => ({ id })) }, { n: 2, defects: ['D4', 'D5', 'D6', 'D7'].map((id) => ({ id })) }];
    const st = (state: string, tile: string) => ({ state, reason: null, run: 3, tile });
    const states = { D1: st('fixing', 'analyzing'), D2: st('fixing', 'checking'), D3: st('fixing', 'checking'), D4: st('fixed', 'merging'),
      D5: { ...st('closed', 'not a defect'), reason: 'dismissed' }, D6: st('open', 'unread'), D7: st('question', 'question'), D9: st('fixed', 'merging') };
    const l = { defects: [], fix: { lastRun: { n: 3, started: null, finished: null }, batches, ask: [], statuses }, states } as unknown as SaturationLedger;
    expect(fixStatsOf(l, 4).map(([word, value]) => `${word} ${value}`)).toEqual([
      'batch 1/4', 'waiting 1', 'analyzing 1', 'verifying 2', 'merging 1', 'not a defect 1', 'question 1', 'unread 1',
    ]);
  });

  it("shows what a live run's batches back so far cost, and nothing from a service that does not say", () => {
    const fix = { lastRun: { n: 3, started: null, finished: null }, batches: [], ask: [], statuses: {} };
    const running = (spentUsd?: number | null) => ({ does: 'fix', jobs: [], log: [], max: 2, ...(spentUsd === undefined ? {} : { spentUsd }) });
    const words = (l: unknown) => fixStatsOf(l as SaturationLedger, 2).map(([word, value]) => `${word} ${value}`);
    expect(words({ defects: [], fix, running: running(1.5) })).toContain('spent $1.50');
    expect(words({ defects: [], fix, running: running(0) })).toContain('spent $0.00');
    expect(words({ defects: [], fix, running: running() }).some((w) => w.startsWith('spent'))).toBe(false);
  });

  it('numbers the batch under way, and stays on the last once every batch is back', () => {
    const batches = [{ defects: [{ id: 'D1' }] }, { defects: [{ id: 'D2' }] }];
    const ledger = (d2: string) => ({ defects: [], fix: { lastRun: { n: 3, started: null, finished: null }, batches, ask: [], statuses: {
      D1: { status: 'fixed', run: 3, branch: 'b', verified: true }, D2: { status: d2, run: 3, branch: null, stage: 'writing' },
    } } }) as unknown as SaturationLedger;
    const batch = (l: SaturationLedger) => fixStatsOf(l, 2).find(([word]) => word === 'batch')?.[1];
    expect(batch(ledger('fixing'))).toBe('2/2');
    expect(batch(ledger('fixed'))).toBe('2/2');
  });

  it("numbers the batch under way by its job's key, for a run that numbers its batches its own way", () => {
    const l = { defects: [], running: { jobs: [{ key: 'b13' }] }, fix: { lastRun: { n: 3, started: null, finished: null }, batches: [{ defects: [{ id: 'D1' }] }], ask: [], statuses: {
      D1: { status: 'fixing', run: 3, branch: null, stage: 'checking' },
    } } } as unknown as SaturationLedger;
    expect(fixStatsOf(l, 19).find(([word]) => word === 'batch')?.[1]).toBe('13/19');
  });

  it("shows the batch under way's commits after the batch while it fixes, and none while it lands", () => {
    const ledger = (last: string) => ({
      defects: [], running: { jobs: [{ key: 'b2', commits: { done: 3, of: 7 } }], log: [`2026-11-28T17:00:00.000Z ${last}`] },
      fix: { lastRun: { n: 3, started: null, finished: null }, batches: [], ask: [], statuses: {} },
    }) as unknown as SaturationLedger;
    expect(fixStatsOf(ledger('batch 2: 7 defects'), 2).slice(0, 2).map(([word, value]) => `${word} ${value}`)).toEqual(['batch 2/2', 'commit 4/7']);
  });

  it('reads a run with no batch out as landing once its log reaches the landing, and its batch as the last', () => {
    const ledger = (jobs: { key: string }[], last: string) => ({
      defects: [], running: { jobs, log: [`2026-11-28T17:00:00.000Z ${last}`] }, fix: { lastRun: { n: 31, started: null, finished: null }, batches: [], ask: [], statuses: {} },
    }) as unknown as SaturationLedger;
    expect(fixPhaseOf(ledger([{ key: 'b4' }], 'batch 4: 1 defects (D2) over 1 files'))).toBe('fixing');
    expect(fixPhaseOf(ledger([], 'batch 4: 1 defects (D2) over 1 files'))).toBe('fixing');
    expect(fixPhaseOf(ledger([], 'batch: waiting for the merge lock, held by round 29'))).toBe('waiting for lock');
    expect(fixPhaseOf(ledger([{ key: 'gate' }], 'preflight: passed on 428b5301f9'))).toBe('landing');
    const fixing = (l: SaturationLedger) => ({ ...l, running: { ...l.running!, does: 'fix' } }) as SaturationLedger;
    expect(pillOf(fixing(ledger([{ key: 'gate' }], 'preflight: passed on 428b5301f9')))).toBe('land');
    expect(pillOf({ running: { does: 'carry' } } as never)).toBe('split');
    expect(pillOf(fixing(ledger([{ key: 'b4' }], 'batch 4: 1 defects (D2) over 1 files')))).toBe('fix');
    const spot = (l: SaturationLedger) => ({ ...l, running: { ...l.running!, does: 'fix', spot: true } }) as SaturationLedger;
    expect(pillOf(spot(ledger([{ key: 'b4' }], 'batch 4: 1 defects (D2) over 1 files')))).toBe('spot');
    expect(pillOf(spot(ledger([{ key: 'gate' }], 'preflight: passed on 428b5301f9')))).toBe('land');
    const guided = (l: SaturationLedger) => ({ ...l, running: { ...l.running!, does: 'fix', guided: true } }) as SaturationLedger;
    expect(pillOf(guided(ledger([{ key: 'b1' }], 'guided fix 155 on d3 at 9ae7f9f018: batch 1, D13 D5')))).toBe('guided');
    expect(pillOf(guided(ledger([{ key: 'gate' }], 'preflight: passed on 428b5301f9')))).toBe('land');
    const leads = (l: SaturationLedger, landing: string) => ({ ...l, running: { ...l.running!, does: 'fix', spot: true, landing } }) as SaturationLedger;
    expect(pillOf(leads(ledger([], 'batch 1: 1 fixed; 1 commits on scour84-storage-b1; verify passed'), 'boarding'))).toBe('land');
    expect(fixPhaseOf(leads(ledger([], 'batch 1: 1 fixed'), 'waiting'))).toBe('waiting for lock');
    expect(clockWordsOf('step', 'spot')[0]).toBe('batch');
    const stats = fixStatsOf(ledger([{ key: 'gate' }], 'record: committed'), 19);
    expect(stats.slice(0, 1).map(([word, value]) => `${word} ${value}`)).toEqual(['batch 19/19']);
    expect(pillOf(fixing(ledger([], "train: scour72-a-b1 joins b's landing (pid 9)")))).toBe('land');
  });

  it('orders live runs land, fix, delve, then held, keeping each pill\'s order', () => {
    const run = (id: string, does: string, last = 'batch 1: 1 defects') => ({ id, defects: [], running: { does, jobs: [], log: [`2026-11-28T17:00:00.000Z ${last}`] } }) as unknown as SaturationLedger;
    const ledgers = [run('a', 'fix', 'preflight: passed on 428b5301f9'), run('b', 'held'), run('c', 'fix'), run('d', 'delve'), run('e', 'delve'), { id: 'f' } as unknown as SaturationLedger] as unknown as ListedLedger[];
    expect(liveInOrder(ledgers).map((l) => l.id)).toEqual(['a', 'c', 'd', 'e', 'b']);
  });

  it('ranks landings by stage, the furthest along first, then spot fixes, fixes and delves', () => {
    const run = (id: string, running: object) => ({ id, defects: [], running: { jobs: [], log: ['2026-11-28T17:00:00.000Z batch 1: 1 defects'], ...running } }) as unknown as ListedLedger;
    const ledgers = [run('gate', { does: 'fix', landing: 'gate' }), run('spot', { does: 'fix', spot: true }), run('open', { does: 'fix', spot: true, landing: 'open' }), run('fix', { does: 'fix' }), run('delve', { does: 'delve' })];
    expect(liveInOrder(ledgers).map((l) => l.id)).toEqual(['gate', 'open', 'spot', 'fix', 'delve']);
  });

  it('draws no card for a landing run, which the Landing panel holds, nor for one riding another\'s landing', () => {
    const run = (id: string, running: object) => ({ id, defects: [], running: { jobs: [], log: ['2026-11-28T17:00:00.000Z batch 1: 1 defects'], ...running } }) as unknown as ListedLedger;
    const ledgers = [run('gate', { does: 'fix', landing: 'gate' }), run('rider', { does: 'fix' }), run('fix', { does: 'fix' }), run('delve', { does: 'delve' })];
    const landing = { area: 'gate', run: 1, pid: 9, stage: 'gate' as const, line: '', since: '', batch: null, lanes: [{ area: 'rider', branch: 'scour2-rider-b1', commits: 1 }] };
    expect(cardedIn(ledgers, [landing]).map((l) => l.id)).toEqual(['fix', 'delve']);
  });

  it("cuts a live spot fix's plan to the defects its lease names, and leaves any other run's whole", () => {
    const fix = { lastRun: null, batches: [{ n: 1, defects: [{ id: 'D1' }, { id: 'D2' }] }, { n: 2, defects: [{ id: 'D3' }, { id: 'D6' }] }], ask: [{ id: 'D9' }], statuses: {} };
    const ledger = (running: object) => ({ fix, running: { jobs: [], log: [], does: 'fix', batches: [{ n: 2, ids: ['D6'] }], ...running } }) as unknown as SaturationLedger;
    expect(withSpotShelf(ledger({ spot: true })).fix).toMatchObject({ batches: [{ n: 2, defects: [{ id: 'D6' }] }], ask: [] });
    expect(withSpotShelf(ledger({})).fix).toBe(fix);
  });
});

describe('ridersOf', () => {
  it('lists the lanes that are another area\'s branch under the area leading the landing', () => {
    const landing = { area: 'editing.actions', run: 78, pid: 1, stage: 'gate' as const, line: '', since: '', batch: null,
      lanes: [{ area: 'editing.actions', branch: 'scour78-editing.actions-b3', commits: 1 }, { area: 'core.canvas.part1_1', branch: 'scour75-core.canvas.part1_1-b3', commits: null }] };
    expect(ridersOf([landing]).get('editing.actions')).toEqual([{ area: 'core.canvas.part1_1', run: 75, commits: null }]);
  });
});

describe('liveStatsOf', () => {
  it("gives a triage job its own figures, none of a delve's", () => {
    const l = (triage?: object) => ({ running: { does: 'triage', jobs: [], log: [], triage } }) as unknown as SaturationLedger;
    expect(liveStatsOf(l({ awaiting: 4, unread: 9 })).map(([word, value]) => [word, value])).toEqual([['questions', '4'], ['queued', '9']]);
    expect(liveStatsOf(l()).map(([, value]) => value)).toEqual(['–', '–']);
  });
});
