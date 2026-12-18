import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });

it('shows the audit map whatever the hash names in a snapshot, which has no scour ledgers to read', async () => {
  vi.stubEnv('VITE_SKULKR_SNAPSHOT', '1');
  vi.resetModules();
  const { readHash } = await import('./hash');
  expect(['', '#weasel', '#weasel/scour/core.animation', '#weasel/dredge'].map((h) => readHash(h).view)).toEqual(['audits', 'audits', 'audits', 'audits']);
});
