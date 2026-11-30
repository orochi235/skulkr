/** The runner a config names: `'local'`, `'onto'`, a module exporting `createRunner(cfg)`, or an object with the interface itself. */
import { pathToFileURL } from 'node:url';
import { fromConfig } from '../config.mjs';
import { createLocalRunner } from './local.mjs';
import { CACHED_TTL_MS, createOntoRunner } from './onto.mjs';
import { withLocal } from './withLocal.mjs';

/** The env that sets a job's place in the fleet's queue for every fleet call it makes: higher goes first, a negative
 *  number behind ordinary work. */
export const priorityEnv = (n) => ({ ONTO_PRIORITY: String(n) });

/** A landing's jobs go ahead of fixes': a landing holds the merge lock, and every run waiting to land waits on it. */
export const landingEnv = priorityEnv(1);

const METHODS = ['run', 'unavailableNodes', 'jobs'];

const check = (runner, what) => {
  const missing = METHODS.filter((m) => typeof runner?.[m] !== 'function');
  if (missing.length) throw new Error(`runner ${what} lacks ${missing.join(', ')}; see src/runner/onto.mjs for the interface`);
  return runner;
};

/** With `cached`, the runner answers fleet listings from what `skulkr fetch` keeps, however old ({@link CACHED_TTL_MS}). */
export const loadRunner = async (cfg, { cached = false } = {}) => {
  const opts = cached ? { ttlMs: CACHED_TTL_MS } : {};
  const r = cfg.runner;
  if (r === 'local' || r === undefined) return createLocalRunner(cfg);
  if (r === 'onto') return withLocal(createOntoRunner(cfg, opts), createLocalRunner(cfg));
  if (typeof r === 'string') {
    const mod = await import(pathToFileURL(fromConfig(cfg, r)).href);
    return check(await mod.createRunner(cfg), r);
  }
  return check(r, 'from the config');
};
