import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PREFS_PREFIX, bindRepo, isRepoPref, repoStorage } from './repoStorage';

const INVERT = `${PREFS_PREFIX}map.invert`;
const SCHEME = `${PREFS_PREFIX}map.scheme`;
const GRAY = `${PREFS_PREFIX}map.gray`;
const seen = () => Object.fromEntries(repoStorage.listSync!(PREFS_PREFIX));

describe('repoStorage', () => {
  beforeEach(() => { bindRepo(null); localStorage.clear(); });
  afterEach(() => { bindRepo(null); localStorage.clear(); });

  it("keeps the map's settings apart by repository and the rest for all of them", async () => {
    bindRepo('weasel');
    await repoStorage.set(SCHEME, 'ice');
    await repoStorage.set(GRAY, 50);
    bindRepo('blits');
    expect(seen()).toEqual({ [GRAY]: 50 });
    await repoStorage.set(SCHEME, 'moss');
    bindRepo('weasel');
    expect(seen()).toEqual({ [GRAY]: 50, [SCHEME]: 'ice' });
    expect(await repoStorage.get(SCHEME)).toBe('ice');
  });

  it('starts a repository from what was kept for all, but for its ramp, and only once', async () => {
    await repoStorage.set(INVERT, true);
    await repoStorage.set(SCHEME, 'ice');
    bindRepo('weasel');
    expect(seen()).toEqual({ [INVERT]: true });
    await repoStorage.delete(INVERT);
    bindRepo(null);
    bindRepo('weasel');
    expect(seen()).toEqual({});
  });

  it('tells an open store each setting that changes with the repository, one unset among them', async () => {
    const changes: unknown[] = [];
    bindRepo('weasel');
    await repoStorage.set(SCHEME, 'ice');
    const stop = repoStorage.subscribe!(PREFS_PREFIX, (c) => changes.push(c));
    bindRepo('blits');
    bindRepo('weasel');
    stop();
    expect(changes).toEqual([[[SCHEME, undefined]], [[SCHEME, 'ice']]]);
  });

  it('names prefs the schema holds', async () => {
    const { DASH_PREFS } = await import('./dashPrefs');
    const { prefLeaves } = await import('@weasel-js/prefs');
    const own = [...prefLeaves(DASH_PREFS)].map(([path]) => path).filter(isRepoPref);
    expect(own).toEqual(expect.arrayContaining(['map.invert', 'map.scheme', 'map.schemes.saturation', 'audits.colorBy', 'saturation.colorBy', 'saturation.heightBy', 'saturation.sizeBy']));
  });
});
