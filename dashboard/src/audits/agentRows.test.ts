import { describe, expect, it } from 'vitest';
import { DEFAULT_ROWS, TABLE_STAGES } from '../../../src/agentTable.mjs';
import { AGENT_DEFAULTS, AGENT_STAGES } from './agentRows';

describe('the Agents tab', () => {
  it("holds the agents table's stages in its order and its built-in rows", () => {
    expect(['delve', ...AGENT_STAGES.map(([s]) => s)]).toEqual(TABLE_STAGES);
    expect(JSON.parse(JSON.stringify(AGENT_DEFAULTS))).toEqual(JSON.parse(JSON.stringify(DEFAULT_ROWS)));
  });
});
