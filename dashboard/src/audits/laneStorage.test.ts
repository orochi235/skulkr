import { afterEach, describe, expect, it, vi } from 'vitest';
import { DASH_PREFS } from './dashPrefs';
import { PREFS_PREFIX, TYPED_MS, bindAgents, bindGates, createTenantStorage } from './laneStorage';
import { localStorageAdapter } from '@weasel-js/storage';

describe('createTenantStorage', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); void bindGates(null); void bindAgents(null); });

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

  it("sends an agents setting to the machine's table and reads the table back, a typed model once typing stops", async () => {
    vi.useFakeTimers();
    const posts: string[] = [];
    let table: { rows: object[] } = { rows: [{ stage: 'delve', sources: [{ harness: 'codex', model: 'gpt-6.2-sol', effort: null }] }, { stage: 'fix', harness: 'claude', model: 'opus', effort: 'medium' }] };
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST') {
        posts.push(url);
        if (url.includes('harness=codex')) table = { ...table, rows: [table.rows[0]!, { stage: 'fix', harness: 'codex', model: 'gpt-6.2-sol', effort: null }] };
      }
      return new Response(JSON.stringify(table), { status: 200 });
    }));
    const at = (set?: Readonly<Record<string, unknown>>) => `/agents${set ? `?${Object.entries(set).map(([k, v]) => `${k}=${v}`).join('&')}` : ''}`;
    await bindAgents(at);
    expect(await localStorageAdapter.get(`${PREFS_PREFIX}agents.delve.sources`)).toBe('codex');
    expect(await localStorageAdapter.get(`${PREFS_PREFIX}agents.delve.codexModel`)).toBe('gpt-6.2-sol');
    expect(await localStorageAdapter.get(`${PREFS_PREFIX}agents.fix.effort`)).toBe('medium');
    const storage = createTenantStorage(DASH_PREFS);
    await storage.set(`${PREFS_PREFIX}agents.fix.harness`, 'codex');
    await vi.waitFor(async () => expect(await localStorageAdapter.get(`${PREFS_PREFIX}agents.fix.model`)).toBe('gpt-6.2-sol'));
    expect(await localStorageAdapter.get(`${PREFS_PREFIX}agents.fix.effort`)).toBe('');
    await storage.set(`${PREFS_PREFIX}agents.review.model`, 'son');
    await storage.set(`${PREFS_PREFIX}agents.review.model`, 'sonnet');
    await storage.set(`${PREFS_PREFIX}agents.delve.sources`, 'claude,codex');
    await vi.advanceTimersByTimeAsync(TYPED_MS);
    expect(posts).toEqual(['/agents?stage=fix&harness=codex', '/agents?stage=delve&sources=claude,codex', '/agents?stage=review&model=sonnet']);
  });
});
