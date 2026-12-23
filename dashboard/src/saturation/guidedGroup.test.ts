import { describe, expect, it } from 'vitest';
import { groupStatsOf, groupedAwayIn, runGroupsIn } from './guidedGroup';
import { sharedPrefixOf } from './runGroups';
import type { SaturationLedger } from './saturation.types';

const ledger = (id: string, run: number | null) => ({ id, area: id, running: { run } }) as unknown as SaturationLedger;

describe('runGroupsIn', () => {
  it('gives a run over several areas one card, led by its first live area, and leaves a lone run and a delve alone', () => {
    const live = [ledger('unpage', 139), ledger('solo', 150), ledger('stamps', 139), ledger('delve', null), ledger('owner', 139)];
    const groups = runGroupsIn(live);
    expect([...groups.keys()]).toEqual(['unpage']);
    expect(groups.get('unpage')!.map((l) => l.id)).toEqual(['unpage', 'stamps', 'owner']);
    expect([...groupedAwayIn(groups)]).toEqual(['stamps', 'owner']);
  });

  it("leads a pooled run's card with the area its log and job run through", () => {
    const pooled = (id: string) => ({ id, area: id, running: { run: 25, batches: [{ n: 1, ids: ['D1'], pool: { lead: 'swift.render' } }] } }) as unknown as SaturationLedger;
    const groups = runGroupsIn([pooled('swift'), pooled('swift.code'), pooled('swift.render')]);
    expect([...groups].map(([k, g]) => [k, g.map((l) => l.id)])).toEqual([['swift.render', ['swift.render', 'swift', 'swift.code']]]);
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
