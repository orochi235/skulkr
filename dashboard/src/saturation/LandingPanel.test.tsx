import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LandingPanel, landingsByStage } from './LandingPanel';
import type { ScourLanding, WaitingBranch } from './saturation.types';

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
    expect(within(pane).getByText('2 waiting')).toBeInTheDocument();
    expect(within(pane).getByText('not landed')).toBeInTheDocument();
    expect(within(pane).getByText('ready')).toBeInTheDocument();
    fireEvent.click(within(pane).getByText('b.c'));
    fireEvent.click(within(pane).getByText('apps.chart'));
    expect(onPick.mock.calls).toEqual([['b.c'], ['apps.chart']]);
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
    expect(screen.getByText('gate').textContent).toBe('4gate');
  });
});
