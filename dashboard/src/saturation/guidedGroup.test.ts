import { describe, expect, it } from 'vitest';
import { groupStatsOf, groupedAwayIn, guidedGroupsIn, sharedPrefixOf } from './guidedGroup';
import type { GuidedRun, SaturationLedger } from './saturation.types';

const ledger = (id: string, run: number) => ({ id, area: id, running: { run } }) as unknown as SaturationLedger;
const guided = (run: number, area: string, branch: string, others: string[]) => ({ run, area, branch, with: others }) as unknown as GuidedRun;

describe('guidedGroupsIn', () => {
  it('gives a group sharing a branch one card, led by its lowest run, and leaves a lone run alone', () => {
    const live = [ledger('owner', 141), ledger('unpage', 139), ledger('stamps', 140), ledger('solo', 150)];
    const runs = [guided(139, 'unpage', 'scour139-group-b1', ['stamps', 'owner']), guided(140, 'stamps', 'scour139-group-b1', ['unpage', 'owner']),
      guided(141, 'owner', 'scour139-group-b1', ['unpage', 'stamps']), guided(150, 'solo', 'scour150-solo-b1', [])];
    const groups = guidedGroupsIn(live, runs);
    expect([...groups.keys()]).toEqual(['unpage']);
    expect(groups.get('unpage')!.map((l) => l.id)).toEqual(['unpage', 'stamps', 'owner']);
    expect([...groupedAwayIn(groups)]).toEqual(['stamps', 'owner']);
  });

  it('sums the status counts and keeps the lead batch', () => {
    expect(groupStatsOf([[['batch', '1/1', 'a'], ['fixed', '5', 't']], [['batch', '1/1', 'a'], ['fixed', '4', 't'], ['question', '1', 'q']]]))
      .toEqual([['batch', '1/1', 'a'], ['fixed', '9', 't', undefined], ['question', '1', 'q']]);
  });
});

describe('sharedPrefixOf', () => {
  it('drops the segments every area shares, leaving each its last', () => {
    expect(sharedPrefixOf(['core.core.scene.recording', 'core.core.scene.nodes'])).toBe('core.core.scene.');
    expect(sharedPrefixOf(['apps.draw.src_2', 'apps.draw.src.dev.inspector'])).toBe('apps.draw.');
    expect(sharedPrefixOf(['geom.a', 'geom'])).toBe('');
    expect(sharedPrefixOf(['ui.a.b'])).toBe('');
  });
});
