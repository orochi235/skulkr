import { describe, expect, it } from 'vitest';
import { DASH_MIGRATIONS } from './dashPrefs';

describe("the dashboard prefs' migrations", () => {
  it('moves the Map and Lanes prefs to the Audits page and drops the delve cap, which the tenant holds', () => {
    const records = new Map<string, unknown>([['map.colorBy', 'cost'], ['lanes.mode', 'clock'], ['map.invert', true], ['saturation.delves', 3]]);
    const auto = new Set(['map.recut']);
    DASH_MIGRATIONS[0]!(records, auto);
    expect(Object.fromEntries(records)).toEqual({ 'audits.colorBy': 'cost', 'audits.lanes.mode': 'clock', 'map.invert': true });
    expect([...auto]).toEqual(['audits.recut']);
  });
});
