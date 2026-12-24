import { afterEach, describe, expect, it, vi } from 'vitest';
import { DASH_PREFS } from './dashPrefs';
import { bindLanes, createTenantStorage } from './laneStorage';
import { PREFS_PREFIX } from './repoStorage';

describe('createTenantStorage', () => {
  afterEach(() => { vi.unstubAllGlobals(); void bindLanes(null); });

  it('sends a reset lane switch to the tenant as the schema default, not only deleting it here', async () => {
    const posts: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST') posts.push(url);
      return new Response('{}', { status: 200 });
    }));
    await bindLanes((set) => `/lanes${set ? `?${Object.entries(set).map(([k, v]) => `${k}=${v}`).join('&')}` : ''}`);
    const storage = createTenantStorage(DASH_PREFS);
    await storage.set(`${PREFS_PREFIX}runs.fixRefill`, false);
    await storage.delete(`${PREFS_PREFIX}runs.fixRefill`);
    expect(posts).toEqual(['/lanes?fixRefill=false', '/lanes?fixRefill=true']);
  });
});
