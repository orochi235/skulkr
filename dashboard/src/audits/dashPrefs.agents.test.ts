import { describe, expect, it } from 'vitest';
import { DASH_MIGRATIONS } from './dashPrefs';

describe('the prefs migrations', () => {
  it("drop the Agents tab's old records, the tab reading the server's table itself", () => {
    const records = new Map<string, unknown>([['agents.fix.model', 'opus'], ['agents.delve.sources', 'codex'], ['map.invert', true]]);
    for (const migrate of DASH_MIGRATIONS) migrate(records, new Set());
    expect([...records.keys()]).toEqual(['map.invert']);
  });
});
