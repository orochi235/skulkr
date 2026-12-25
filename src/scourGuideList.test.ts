import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { liveScourOf } from './delveLive.mjs';
import { writeLedger } from './ledger.mjs';
import { saturateCommand } from './saturate.mjs';
import { openGuidedRunOf } from './scourGuide.mjs';
import { guideListLines, leftOutOf } from './scourGuideList.mjs';
import { lockOf } from './scourGuideRun.mjs';
import { fixingRunner, project, scratch } from './scourTestKit.ts';

let fleetWas: string | undefined;
beforeEach(() => {
  fleetWas = process.env.SKULKR_FLEET;
  process.env.SKULKR_FLEET = scratch();
});
afterEach(() => {
  if (fleetWas === undefined) delete process.env.SKULKR_FLEET;
  else process.env.SKULKR_FLEET = fleetWas;
});

const env = { CLAUDE_PID: String(process.pid), CLAUDE_CODE_SESSION_ID: 'session-1' };

const guidable = () => {
  const p = project();
  const defect = (k: number) => ({ id: `D${k}`, claim: `claim ${k}`, where: `src/x.ts:${k}`, sightings: [1] });
  writeLedger(p.cfg, { area: 'src', commit: p.git('rev-parse', 'main'), files: ['src/x.ts'], occasions: Array.from({ length: 10 }, () => ({})), defects: [1, 2].map(defect) });
  const guide = async (...argv: string[]) => {
    const said: string[] = [];
    const r = await saturateCommand(p.cfg, fixingRunner().runner, p.root, ['drive', ...argv], (l: string) => said.push(l), { env });
    return { r, said };
  };
  return { ...p, guide };
};

describe('leftOutOf', () => {
  it('finds a branch id among a capstone report\'s left-out lists', () => {
    const landing = 'main fast-forwarded to fe9450636a and pushed to origin; capstone repair: left out svg.part2_2-b1, whose repair still failed; the capstone ran again green';
    expect(leftOutOf(landing, 'svg.part2_2-b1')).toBe(true);
    expect(leftOutOf(landing, 'svg.part2-b1')).toBe(false);
    expect(leftOutOf('main fast-forwarded to abc; capstone repair: left out a-b1, b-b2, whose repair still failed', 'b-b2')).toBe(true);
    expect(leftOutOf('main fast-forwarded to abc', 'a-b1')).toBe(false);
  });
});

describe('skulkr scour drive ls', () => {
  it('lists an open guided run with its live holder, and one a landing left out as still open', async () => {
    const { cfg, guide } = guidable();
    await guide('src', '--defects', 'D1');
    const { r } = await guide('ls', '--json');
    expect(r.runs).toEqual([expect.objectContaining({ run: 1, area: 'src', branch: 'scour1-src-b1', state: 'fixing', alive: true })]);
    expect(r.runs[0].holder.session).toBe('session-1');

    // A landing that landed `main` and left this run's branch out: the run stays open, its holder gone.
    const record = join(openGuidedRunOf(cfg, 'src')!.dir, 'record.json');
    writeFileSync(record, JSON.stringify({ ...JSON.parse(readFileSync(record, 'utf8')), finished: new Date().toISOString(), landing: 'main fast-forwarded to abc; capstone repair: left out src-b1, whose repair still failed' }));
    writeFileSync(lockOf(cfg, 'src'), JSON.stringify({ pid: 999_999, at: new Date().toISOString(), does: 'fix', jobs: 'fix-1', guided: true }));
    expect(openGuidedRunOf(cfg, 'src')?.n).toBe(1);
    const after = (await guide('ls', '--json')).r;
    expect(after.runs).toEqual([expect.objectContaining({ run: 1, state: 'left out', alive: false })]);
    // Listing clears a lock whose holder is dead.
    expect(after.stale).toEqual([]);
    expect(existsSync(lockOf(cfg, 'src'))).toBe(false);
  });

  it("frees a landed run's area though the session that opened it lives on, and never a landing's own lock", async () => {
    const { cfg, guide } = guidable();
    await guide('src', '--defects', 'D1');
    const lock = lockOf(cfg, 'src');
    await guide('ls');
    expect(existsSync(lock)).toBe(true);

    const record = join(openGuidedRunOf(cfg, 'src')!.dir, 'record.json');
    writeFileSync(record, JSON.stringify({ ...JSON.parse(readFileSync(record, 'utf8')), landing: 'main merged abc by hand', stage: 'landed' }));
    const held = readFileSync(lock, 'utf8');
    writeFileSync(lock, JSON.stringify({ ...JSON.parse(held), landing: true }));
    await guide('ls');
    expect(existsSync(lock)).toBe(true);

    writeFileSync(lock, held);
    expect(liveScourOf(cfg, 'src')?.run).toBe(1);
    await guide('ls');
    expect(existsSync(lock)).toBe(false);
    expect(liveScourOf(cfg, 'src')).toBe(null);
  });

  it('says when nothing is open', () => {
    expect(guideListLines({ runs: [], stale: [] })).toEqual(['no guided runs open, and no stale locks']);
  });

  it("prints each run's tally of its defects, padded to the widest", () => {
    const now = Date.parse('2026-12-10T12:00:00Z');
    const row = (run: number, result: string) => ({ run, area: 'src', state: 'fixing', since: '2026-12-10T11:00:00Z', holder: null, alive: false, result });
    expect(guideListLines({ runs: [row(723, '5 closed, 8 fixed of 13'), row(724, '2 open of 2')], stale: [] }, now)).toEqual([
      ' 723  src   fixing                1h  5 closed, 8 fixed of 13  -',
      ' 724  src   fixing                1h  2 open of 2              -',
    ]);
  });
});
