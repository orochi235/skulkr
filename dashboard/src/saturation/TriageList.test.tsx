import { describe, expect, it } from 'vitest';
import { screen, within } from '@testing-library/react';
import { renderWithIcons } from '@dash/test/icons';
import type { ListedLedger } from './saturation.types';
import { asksByAreaOf, TriageList, triageTitleOf } from './TriageList';

describe('asksByAreaOf', () => {
  it('groups asks by area, in the order each area was first asked, each why on a line', () => {
    expect(asksByAreaOf([
      { area: 'a', ids: ['D1'], why: 'changes the API', date: '1' },
      { area: 'b', ids: ['D2', 'D3'], why: 'file it', date: '2' },
      { area: 'a', ids: ['D4'], why: 'pick one', unsettled: 'a tolerance nobody stated', date: '3' },
    ])).toEqual([
      { area: 'a', ids: ['D1', 'D4'], whys: ['D1: changes the API', 'D4: pick one (no rule settles it: a tolerance nobody stated)'] },
      { area: 'b', ids: ['D2', 'D3'], whys: ['D2 D3: file it'] },
    ]);
  });
});

describe('triageTitleOf', () => {
  it('says a triage job is on it, and since when', () => {
    expect(triageTitleOf({ area: 'a', awaiting: 1, unread: 2, held: 'triage', since: '2026-12-20T10:00:00Z' })).toBe('a: 1 awaiting a ruling, 2 unread for a shared cause; triaging now, since 2026-12-20T10:00:00Z');
    expect(triageTitleOf({ area: 'a', awaiting: 1, unread: 2, held: 'fix' })).toMatch(/held by a fix until it ends$/);
  });
});

describe('TriageList', () => {
  it("gives a queued area the delve queue's badges: experiment, tripped gate, open questions, and size", () => {
    const ledger = { id: 'a', area: 'a', lines: 3000, code: 1900, tripped: ['price'], experiment: { name: 'arms' }, counts: { questions: 2 } } as unknown as ListedLedger;
    renderWithIcons(<TriageList rows={[{ area: 'a', awaiting: 1, unread: 4, held: null }]} ledgers={[ledger]} picked={null} onPick={() => {}} sort={null} onSort={() => {}} onRun={undefined} />);
    const list = screen.getByLabelText('Triage queue');
    for (const name of ['experiment arms', 'stop gate tripped', '2 open questions']) expect(within(list).getByRole('img', { name })).toBeInTheDocument();
    expect(within(list).getByText('(1.9k)')).toBeInTheDocument();
  });
});
