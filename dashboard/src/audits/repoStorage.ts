/** This browser's storage, with the maps' own settings kept apart for each repository: the store reads and writes them
 *  under one set of keys, and they are held under the repository shown's. */
import { localStorageAdapter } from '@weasel-js/storage';

/** The prefix the prefs store keeps its records under. */
export const PREFS_PREFIX = 'skulkr.dashboard.prefs.';
const REPO_PREFIX = 'skulkr.dashboard.repo.';
const SEEDED_PREFIX = 'skulkr.dashboard.repo-seeded.';

/** What a repository starts with from what this browser kept for all of them (before 2026-12-23): all but the ramps, whose
 *  default became the repository's own. */
const SEEDED = ['map.invert', 'audits.colorBy', 'saturation.colorBy', 'saturation.heightBy', 'saturation.sizeBy'];

/** Whether the pref at `path` is each repository's own. */
export const isRepoPref = (path: string): boolean => SEEDED.includes(path) || path === 'map.scheme' || path.startsWith('map.schemes.');

type Change = [key: string, value: unknown];
type Listener = (changes: Change[]) => void;
const base = localStorageAdapter;
const listeners = new Set<Listener>();
let repo: string | null = null;

const isRepoKey = (key: string) => key.startsWith(PREFS_PREFIX) && isRepoPref(key.slice(PREFS_PREFIX.length));
// A slash ends the name, which may itself hold dots.
const ownPrefix = (name: string) => `${REPO_PREFIX}${name}/`;
const heldAt = (key: string) => (repo !== null && isRepoKey(key) ? ownPrefix(repo) + key.slice(PREFS_PREFIX.length) : key);

/** The records under `prefix` as the store names them, given each as it is held; before a repository is shown, those kept
 *  for all of them. */
const seenAs = (prefix: string, records: readonly Change[]): Change[] => {
  const own = repo === null ? null : ownPrefix(repo);
  return records.flatMap(([key, value]): Change[] => {
    const seen = own !== null && key.startsWith(own) ? PREFS_PREFIX + key.slice(own.length)
      : key.startsWith(REPO_PREFIX) || (own !== null && isRepoKey(key)) ? null : key;
    return seen?.startsWith(prefix) ? [[seen, value]] : [];
  });
};

const listNow = (prefix: string): Change[] =>
  seenAs(prefix, [...base.listSync!(prefix), ...(repo === null ? [] : base.listSync!(ownPrefix(repo)))]);

export const repoStorage: typeof localStorageAdapter = {
  ...base,
  get: (key) => base.get(heldAt(key)),
  set: (key, value) => base.set(heldAt(key), value),
  delete: (key) => base.delete(heldAt(key)),
  list: async (prefix) => listNow(prefix),
  listSync: listNow,
  subscribe: (prefix, on) => {
    const pass: Listener = (changes) => { const hit = seenAs(prefix, changes); if (hit.length) on(hit); };
    listeners.add(on);
    const stops = [base.subscribe?.(prefix, pass), base.subscribe?.(REPO_PREFIX, pass)];
    return () => { listeners.delete(on); for (const stop of stops) stop?.(); };
  },
};

/** Shows `name`'s own settings from here on, telling the store of each that differs. */
export function bindRepo(name: string | null): void {
  if (name === repo) return;
  const ownNow = () => new Map(listNow(PREFS_PREFIX).filter(([key]) => isRepoKey(key)));
  const was = ownNow();
  repo = name;
  if (name !== null) seed(name);
  const now = ownNow();
  const changes = [...new Set([...was.keys(), ...now.keys()])].map((key): Change => [key, now.get(key)]);
  if (changes.length) for (const on of listeners) on(changes);
}

function seed(name: string): void {
  try {
    if (localStorage.getItem(SEEDED_PREFIX + name) !== null) return;
    for (const path of SEEDED) {
      const kept = localStorage.getItem(PREFS_PREFIX + path);
      if (kept !== null) localStorage.setItem(ownPrefix(name) + path, kept);
    }
    localStorage.setItem(SEEDED_PREFIX + name, '1');
  } catch {
    // Full or refused storage: the repository starts from the defaults.
  }
}
