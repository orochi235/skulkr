import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, screen, within } from '@testing-library/react';
import { WeaselProvider } from '@weasel-js/core';
import { renderWithIcons } from '@dash/test/icons';
import { fixFigureOf } from './FixList';
import { HistoryList } from './HistoryList';
import { LedgerHero } from './LedgerHero';
import { listedLedgerOf } from './fixStatus';
import type { DefectState, FixQueueRow, SaturationLedger, ScourHistoryRow } from './saturation.types';

afterEach(cleanup);

// Drive 723 as the server serves it: 13 defects, 8 fixed on its unlanded branch, 4 ruled fixed, 1 dismissed.
const ids = Array.from({ length: 13 }, (_, i) => `D${i + 1}`);
const stateOf = (i: number): DefectState => (i < 8 ? { state: 'fixed', reason: null, run: 723, tile: 'merging' }
  : i < 12 ? { state: 'closed', reason: 'ruled fixed', run: 723, tile: 'fixed' }
  : { state: 'closed', reason: 'dismissed', run: 723, tile: 'not a defect' });
const tally = { open: 0, fixing: 0, fixed: 8, landing: 0, closed: 5, question: 0, closedBy: { 'ruled fixed': 4, dismissed: 1 } };
const ledger = {
  id: 'x', area: 'x', commit: 'c', files: 1, lines: null, occasions: 5, sources: {}, costUsd: 1, distinct: 13, total: 13, unseen: 0, nextNew: null, nextUsd: null,
  limit: { usd: 1, times: null, goingUsd: null, text: '$1' }, defectsPerKloc: null, unseenPerKloc: null, usdPerKloc: null, passes: [], stopped: null, updated: null,
  defects: ids.map((id) => ({ id, claim: id, where: 'x.ts:1', severity: '', sightings: 1, seenAt: [1], firstOccasion: 1, sources: ['claude'], onlyBy: null, registry: null })),
  running: null, fix: null, states: Object.fromEntries(ids.map((id, i) => [id, stateOf(i)])), tally,
} as unknown as SaturationLedger;
const queueRow: FixQueueRow = { area: 'x', running: false, run: true, done: 0, open: 0, batches: 0, questions: 0, tally };
const historyRow = { kind: 'fix', run: 723, areas: ['x'], ledger: null, started: '2026-12-10T10:00:00Z', ended: null, usd: 2, batches: 1, defects: 13, tally: { ...tally, later: 0 }, result: '5 closed, 8 fixed of 13' } as ScourHistoryRow;

describe('the served model', () => {
  it("the queue row, history row and hero agree for drive 723's fixture", () => {
    renderWithIcons(<WeaselProvider><LedgerHero ledger={ledger} /><HistoryList rows={[historyRow]} picked={null} onPick={() => {}} /></WeaselProvider>);
    const hero = new Map([...document.querySelectorAll('dl[aria-label="Defects at a glance"] dd')].map((dd) => [dd.previousElementSibling!.textContent, dd.textContent]));
    const listed = listedLedgerOf(ledger);
    const queue = { unlanded: fixFigureOf(queueRow, listed, 'unlanded'), closed: fixFigureOf(queueRow, listed, 'closed'), open: fixFigureOf(queueRow, listed, 'open') };
    expect(queue).toEqual({ unlanded: 8, closed: 5, open: 0 });
    expect([hero.get('fixing'), hero.get('closed'), hero.get('open')]).toEqual(['8', '5', '0']);
    const row = screen.getByTitle(/5 closed, 8 fixed of 13/);
    expect(['closed', 'fixed, not landed'].map((label) => within(row).getByLabelText(label).parentElement!.textContent)).toEqual(['5', '8']);
  });
});
