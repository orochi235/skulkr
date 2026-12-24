import { afterEach, describe, expect, it, vi } from 'vitest';
import { DASH_PREFS } from './dashPrefs';
import { bindGates, createTenantStorage } from './laneStorage';
import { PREFS_PREFIX } from './repoStorage';

describe('createTenantStorage', () => {
  afterEach(() => { vi.unstubAllGlobals(); void bindGates(null); });

  it('sends a reset gate switch to the tenant as the schema default, not only deleting it here', async () => {
    const posts: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST') posts.push(url);
      return new Response('{}', { status: 200 });
    }));
    await bindGates((set) => `/gates${set ? `?${Object.entries(set).map(([k, v]) => `${k}=${v}`).join('&')}` : ''}`);
    const storage = createTenantStorage(DASH_PREFS);
    await storage.set(`${PREFS_PREFIX}gates.yield.on`, true);
    await storage.delete(`${PREFS_PREFIX}gates.yield.on`);
    expect(posts).toEqual(['/gates?yield=on', '/gates?yield=off']);
  });
});
