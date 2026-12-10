import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LandingPanel, landingsByStage, nowOf } from './LandingPanel';
import type { GuidedList, SaturationLedger, ScourLanding, WaitingBranch } from './saturation.types';
import type { Stamp } from '@dash/audits/liveTime';

const landing: ScourLanding = {
  area: 'a', run: 47, pid: 9, stage: 'preflight', line: 'preflight: passed on db17', since: '2026-11-29T10:00:00Z', batch: 'batch/2026-11-29-scour47',
  lanes: [{ area: 'a', branch: 'scour47-a-b1', commits: 22 }, { area: 'b.c', branch: 'scour46-b.c-b2', commits: 3 }],
};
const waiting: WaitingBranch[] = [
  { area: 'apps.theme-editor', branch: 'scour39-apps.theme-editor-b1', run: 39, commits: 7, fixed: 7, ready: false, at: '2026-11-29T05:09:49Z' },
  { area: 'apps.chart', branch: 'scour72-apps.chart-b1', run: 72, commits: 1, fixed: 1, ready: true, at: '2026-11-30T03:49:43Z' },
];

describe('LandingPanel', () => {
  it('lists the landing batch\'s step and branches, then the branches waiting to land, a row picking its area', () => {
    const onPick = vi.fn();
    render(<LandingPanel landings={[landing]} waiting={waiting} onPick={onPick} />);
    const pane = screen.getByRole('region', { name: 'Landing' });
    expect(within(pane).getByText('preflight')).toBeInTheDocument();
    expect(within(pane).getByText('batch/2026-11-29-scour47')).toBeInTheDocument();
    expect(within(pane).getByText('22 commits')).toBeInTheDocument();
    expect(within(pane).getByText('preflight: passed on db17')).toBeInTheDocument();
    expect(within(pane).getByText('2 waiting')).toBeInTheDocument();
    expect(within(pane).getByText('not landed')).toBeInTheDocument();
    expect(within(pane).getByText('ready')).toBeInTheDocument();
    fireEvent.click(within(pane).getByText('b.c'));
    fireEvent.click(within(pane).getByText('apps.chart'));
    expect(onPick.mock.calls).toEqual([['b.c'], ['apps.chart']]);
  });

  it("opens its live run's card as a callout from the batch's head, where the run is live", async () => {
    const run = { id: 'a', area: 'a', files: 3, lines: 900, defects: [], sources: {}, occasions: 0, running: { does: 'fix', landing: 'preflight', pid: 9, since: '2026-11-29T10:00:00Z', jobs: [], log: ['2026-11-29T10:00:00.000Z preflight: started'] } } as unknown as SaturationLedger;
    render(<LandingPanel landings={[landing]} waiting={[]} live={[run]} stamp={{ asOf: Date.parse('2026-11-29T10:05:00Z'), arrived: 0 } satisfies Stamp} onPick={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: "a's landing: its jobs and log" }));
    const card = await screen.findByRole('dialog', { name: "a's landing" });
    expect(card.textContent).toContain('pid 9');
    expect(within(card).getByText(/preflight: started/)).toBeInTheDocument();
  });

  it('lists the guided runs still open, flagging a dead holder, and the stale locks', () => {
    const onPick = vi.fn();
    const holder = (pid: number) => ({ pid, session: null, configDir: null, since: '2026-12-06T04:00:00Z' });
    const guided: GuidedList = {
      runs: [
        { run: 229, area: 'svg.part2_2', branch: 'scour229-svg.part2_2-b1', state: 'landing', holder: holder(3250), alive: true, landing: null, since: '2026-12-06T01:57:44Z' },
        { run: 233, area: 'stroke_4', branch: 'scour233-stroke_4-b1', state: 'left out', holder: holder(89514), alive: false, landing: 'main fast-forwarded; left out stroke_4-b1', since: '2026-12-06T02:00:00Z' },
      ],
      stale: [{ area: 'animator_3', does: 'ingest', run: null, holder: holder(3177) }],
    };
    render(<LandingPanel landings={[]} waiting={[]} guided={guided} onPick={onPick} />);
    const pane = screen.getByRole('region', { name: 'Landing' });
    expect(within(pane).getByText('Guided runs')).toBeInTheDocument();
    expect(within(pane).getByText('pid 3250')).toBeInTheDocument();
    expect(within(pane).getByText('pid 89514, dead')).toBeInTheDocument();
    expect(within(pane).getByText('left out')).toHaveAttribute('title', 'main fast-forwarded; left out stroke_4-b1');
    expect(within(pane).getByText('pid 3177, dead')).toBeInTheDocument();
    fireEvent.click(within(pane).getByText('stroke_4'));
    expect(onPick.mock.calls).toEqual([['stroke_4']]);
  });

  it('says when no batch is landing', () => {
    render(<LandingPanel landings={[]} waiting={[]} onPick={() => {}} />);
    expect(screen.getByText('No batch landing now.')).toBeInTheDocument();
  });
});

describe('the landings\' order', () => {
  it('puts the furthest along first, the newest first within a stage, and numbers each badge by its stage', () => {
    const at = (pid: number, stage: ScourLanding['stage'], since: string): ScourLanding => ({ ...landing, pid, stage, since });
    const sorted = landingsByStage([at(1, 'waiting', '3'), at(2, 'gate', '1'), at(3, 'combining', '2'), at(4, 'gate', '2'), at(5, 'repairing', '1')]);
    expect(sorted.map((l) => l.pid)).toEqual([5, 4, 2, 3, 1]);
    render(<LandingPanel landings={[at(2, 'gate', '1')]} waiting={[]} onPick={() => {}} />);
    expect(screen.getByText('gate').textContent).toBe('6gate');
  });
  it("says what a repairing landing waits on: each repair's area and its newest line", () => {
    const repairing: ScourLanding = { ...landing, stage: 'repairing', line: 'capstone: 6 failures; a-b1 5; 1 unattributed',
      repairs: [{ kind: 'capstone', area: 'a', phase: 'verifying', now: 'on the fleet as weasel-verify-74c03cece7' }] };
    expect(nowOf(repairing)).toBe('capstone repair of a: on the fleet as weasel-verify-74c03cece7');
    render(<LandingPanel landings={[repairing]} waiting={[]} onPick={() => {}} />);
    expect(screen.getByText('repairing · verifying')).toBeInTheDocument();
    expect(screen.getByText('capstone repair of a: on the fleet as weasel-verify-74c03cece7')).toBeInTheDocument();
  });
});

describe('laneFixedOf', () => {
  it("counts the defects a lane's own run fixed in its live area, none where unknown", async () => {
    const { laneFixedOf } = await import('./LandingPanel');
    const fixed = (run: number) => ({ state: 'fixed', reason: null, run, tile: 'merging' });
    const states = { D1: fixed(7), D2: fixed(6), D3: { state: 'question', reason: null, run: 7, tile: 'question' }, D4: { state: 'closed', reason: 'landed', run: 7, tile: 'fixed' } };
    const live = [{ id: 'a', defects: [], states }] as never;
    expect(laneFixedOf('a', 'scour7-a-b1', live)).toBe(2);
    expect(laneFixedOf('b', 'scour7-b-b1', live)).toBeNull();
    expect(laneFixedOf('a', 'audit7-a', live)).toBeNull();
    // A guided group's second run lands its group's branch, named for the first run.
    expect(laneFixedOf('a', 'scour6-group-b1', live, 7)).toBe(2);
  });
});
