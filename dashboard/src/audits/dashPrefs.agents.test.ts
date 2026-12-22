import { describe, expect, it } from 'vitest';
import { DASH_PREFS } from './dashPrefs';

describe('the Agents tab', () => {
  it('draws each stage, delve too, as one line led by its name', () => {
    const stages = Object.values(DASH_PREFS.children.agents.children) as { as?: string; lead?: string }[];
    expect(stages.length).toBeGreaterThan(10);
    expect(stages.every((g) => g.as === 'bar' && g.lead === 'label')).toBe(true);
  });
});
