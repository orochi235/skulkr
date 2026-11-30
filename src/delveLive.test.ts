import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { liveScourOf } from './delveLive.mjs';
import { project } from './scourTestKit.ts';

const lease = (cfg: { state: string }, area: string, extra: object) => {
  mkdirSync(join(cfg.state, 'scour', area), { recursive: true });
  writeFileSync(join(cfg.state, 'scour', area, 'lock'), JSON.stringify({ pid: process.pid, at: new Date().toISOString(), ...extra }));
};

describe('liveScourOf', () => {
  it("reads a fix run's number off its lease's run directory, and none for a delve", () => {
    const { cfg } = project(['lib', 'src']);
    lease(cfg, 'lib', { does: 'fix', jobs: 'fix-59' });
    lease(cfg, 'src', { does: 'delve' });
    expect(liveScourOf(cfg, 'lib')?.run).toBe(59);
    expect(liveScourOf(cfg, 'src')?.run).toBeNull();
  });

  it('badges the account its lease names, and none for a lease without one', () => {
    const { cfg } = project(['lib', 'src']);
    lease(cfg, 'lib', { does: 'fix', jobs: 'fix-59', configDir: '/u/.claude-abc' });
    lease(cfg, 'src', { does: 'delve' });
    expect(liveScourOf(cfg, 'lib')?.account).toBe('ABC');
    expect(liveScourOf(cfg, 'src')?.account).toBeNull();
  });
});
