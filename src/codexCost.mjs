/**
 * What a stretch of a Codex session cost, read from the rollout Codex keeps for it:
 * `$CODEX_HOME/sessions/<yyyy>/<mm>/<dd>/rollout-<time>-<thread id>.jsonl`. Its `token_count` events carry the session's
 * running `total_token_usage`, each timestamped, and its `turn_context` records the model; a stretch costs the growth
 * of those totals inside it, priced as `src/agent/codex.mjs` prices a job.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

/** Where Codex keeps its sessions. */
export const codexSessionsDirOf = (env = process.env) => join(env.CODEX_HOME || join(homedir(), '.codex'), 'sessions');

/** The rollout of Codex thread `id`, or undefined where none is kept. */
export const rolloutOf = (id, env = process.env) => {
  const root = codexSessionsDirOf(env);
  if (!id || !existsSync(root)) return undefined;
  const tail = `-${id}.jsonl`;
  const walk = (dir, depth) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory() && depth < 3) {
        const got = walk(p, depth + 1);
        if (got) return got;
      } else if (e.isFile() && e.name.endsWith(tail)) return p;
    }
    return undefined;
  };
  return walk(root, 0);
};

/** A rollout's usage points, `[{ at (ms), model, total }]` in order, kept per file and size so a reread is free. */
const pointsCache = new Map();
const pointsOf = (path) => {
  const size = statSync(path).size;
  const hit = pointsCache.get(path);
  if (hit?.size === size) return hit.points;
  const points = [];
  let model = null;
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    if (line.includes('"turn_context"')) {
      const m = /"model":"([^"]+)"/.exec(line);
      if (m) model = m[1];
    } else if (line.includes('"token_count"') && line.includes('"total_token_usage"')) {
      let rec;
      try {
        rec = JSON.parse(line);
      } catch {
        continue;
      }
      const total = rec.payload?.info?.total_token_usage;
      const at = Date.parse(rec.timestamp ?? '');
      if (total && Number.isFinite(at)) points.push({ at, model, total });
    }
  }
  pointsCache.set(path, { size, points });
  return points;
};

/** What `usage`, a `token_count` total or a difference of two, costs at `price` ({ input, cachedInput, output } per
 *  million tokens). */
const priced = (u, price) => {
  const cached = u.cached_input_tokens ?? 0;
  const input = Math.max(0, (u.input_tokens ?? 0) - cached) + (u.cache_write_input_tokens ?? 0);
  return (input * price.input + cached * price.cachedInput + (u.output_tokens ?? 0) * price.output) / 1e6;
};

const KEYS = ['input_tokens', 'cached_input_tokens', 'cache_write_input_tokens', 'output_tokens'];
const minus = (a, b) => Object.fromEntries(KEYS.map((k) => [k, Math.max(0, (a[k] ?? 0) - (b?.[k] ?? 0))]));

/**
 * What Codex thread `id` spent from `from` to `to` (ms), in dollars, priced by `prices` (`cfg.codex.prices`): null where
 * no rollout is kept or it names a model `prices` lacks.
 */
export const codexStretchCostOf = ({ id, from, to = Date.now(), prices, env = process.env }) => {
  const path = rolloutOf(id, env);
  if (!path) return null;
  const points = pointsOf(path);
  let before = null;
  let usd = 0;
  for (const p of points) {
    if (p.at < from) {
      before = p;
      continue;
    }
    if (p.at > to) break;
    const price = prices?.[p.model];
    if (!price) return null;
    usd += priced(minus(p.total, before?.total), price);
    before = p;
  }
  return usd;
};

/** The Codex thread a guided batch's `fix.log` names on its first line (`skulkr: guided by Codex session <id>`), or
 *  null for a batch Claude Code or no session guided. */
export const codexThreadOf = (fixLog) => /^skulkr: guided by Codex session ([\w-]+)/.exec(fixLog)?.[1] ?? null;

/** When Codex thread `id` next opened a guided batch after `opened` (ms) in another run under `scourDir` (the tenant's
 *  scour state, holding `fix-<N>/jobs/<area>~b<n>/`), or Infinity: the thread moved on to it then, so what it spends
 *  after is that batch's. `run` and `n` name the batch's own run directory and number, whose group members open
 *  together. */
export const nextOpenedBy = (scourDir, id, opened, run, n) => {
  let next = Infinity;
  if (!existsSync(scourDir)) return next;
  for (const r of readdirSync(scourDir)) {
    if (!/^fix-\d+$/.test(r)) continue;
    const jobs = join(scourDir, r, 'jobs');
    if (!existsSync(jobs)) continue;
    for (const j of readdirSync(jobs)) {
      if (r === run && j.endsWith(`~b${n}`)) continue;
      const guided = join(jobs, j, 'guided.json');
      if (!existsSync(guided)) continue;
      const at = statSync(guided).birthtimeMs;
      if (at <= opened || at >= next) continue;
      let log = '';
      try {
        log = readFileSync(join(jobs, j, 'fix.log'), 'utf8').slice(0, 200);
      } catch {}
      if (codexThreadOf(log) === id) next = at;
    }
  }
  return next;
};
