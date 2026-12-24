/**
 * The onto runner: each job is one `onto do` from the frozen tree, in a node tree named by the job, with what the job
 * writes under `out` brought back to `to`. onto's own README covers `do`, `status` and `jobs`.
 */
import { execFileSync, spawn } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { readJson, writeJson } from '../json.mjs';

const BUSY = /working tree .* is busy/;
const REFUSED = /\bquiet\b|refuses|is offline|not reachable|unavailable/i;
/**
 * onto's own error from `onto do`'s stderr: from its last `onto do: ` line on, or empty. The job's own output shares
 * the stream, so a fixer that printed "unavailable" is never read as onto refusing it.
 */
export const ontoErrorOf = (stderr) => {
  const at = stderr.lastIndexOf('onto do: ');
  return at < 0 || (at > 0 && stderr[at - 1] !== '\n') ? '' : stderr.slice(at);
};

/** What one `onto do`'s `{ status, stderr, tail, launch? }` (`ontoOnce`'s answer) says happened, as `run` answers it. */
export const launchOf = (r) => {
  const error = ontoErrorOf(r.stderr);
  return {
    status: r.status,
    busy: r.status !== 0 && BUSY.test(error),
    refused: r.status !== 0 && REFUSED.test(error) && !/job .* (failed|exited)/.test(error),
    noRoom: r.status !== 0 && NO_ROOM.test(launchLinesOf(r.launch ?? r.tail)),
    node: nodeOfLaunch(r.launch ?? r.tail),
  };
};

/** onto's own lines before its `job <id> on <node>` line, so a job's output never reads as onto's refusal. */
const launchLinesOf = (tail) => {
  const at = /^\s*job\s+\S+\s+on\s+\S+/m.exec(tail)?.index;
  return at === undefined ? tail : tail.slice(0, at);
};

/** The node onto started a job on, from its `job <id> on <node>` line. */
export const nodeOfLaunch = (text) => /^\s*job\s+\S+\s+on\s+(\S+)/m.exec(text)?.[1];

/** onto's answer when every node it tried is at its ceiling of working trees. */
export const NO_ROOM = /at or over this node's [\d.]+ \w+ ceiling|will not take a new tree/;

const ICONS = { fix: 'wrench.and.screwdriver', review: 'doc.text.magnifyingglass' };

/** `onto do`'s arguments for `job`; see `createOntoRunner`'s `run`. */
export const ontoArgs = (job) => [
  'do', ...(job.gui ? ['--gui'] : []), '--kind', job.kind,
  ...(job.node ? ['--node', job.node] : []), ...(job.tree ? ['--in', job.tree] : []), ...(job.ref ? ['--ref', job.ref] : []), '--force',
  '--timeout', job.timeout, '--expect', job.expect, '--task', job.task, '--about', job.about,
  '--icon', job.icon ?? ICONS[job.kind] ?? ICONS.review,
  '--out', job.out, '--to', job.to,
  ...Object.entries(job.env ?? {}).flatMap(([k, v]) => ['--env', `${k}=${v}`]),
  '--', 'bash', '-lc', job.shell,
];

/** How much of the end of onto's output, and of its stderr, is kept: enough for its closing lines. */
const TAIL = 4000;
/** The most launch text kept while no job line has come. */
const LAUNCH_MAX = 64_000;

/** `text` cut to its last `n` characters, starting at a line, so a cut line never reads as one of onto's. */
const lastOf = (text, n) => {
  if (text.length <= n) return text;
  const cut = text.slice(-n);
  return cut.slice(cut.indexOf('\n') + 1);
};

/**
 * onto's output as it streams, kept bounded: `launch`, everything up to and including the first `job <id> on <node>`
 * line, so where the job went outlives any amount of its output; `tail`, the last characters of both streams; and
 * `stderr`, the last characters of stderr, enough for `ontoErrorOf`.
 */
export const createOntoOutput = () => {
  let launch = '';
  let launched = false;
  let tail = '';
  let stderr = '';
  return {
    add: (chunk, { err = false } = {}) => {
      const text = String(chunk);
      tail = lastOf(tail + text, TAIL);
      if (err) stderr = lastOf(stderr + text, TAIL);
      if (launched) return;
      launch = (launch + text).slice(0, LAUNCH_MAX);
      // Only complete lines: a chunk cut inside the job line would otherwise cut the node's name short.
      const line = /^\s*job\s+\S+\s+on\s+\S+.*$/m.exec(launch.slice(0, launch.lastIndexOf('\n') + 1));
      if (line) {
        launched = true;
        launch = launch.slice(0, line.index + line[0].length);
      }
    },
    result: () => ({ stderr, tail, launch }),
    /** The node the job started on, once onto's line for it has come. */
    node: () => (launched ? nodeOfLaunch(launch) : undefined),
  };
};

/** Runs onto once with `args` from `cwd`, its output appended to `log`. Answers `{ status, ...createOntoOutput's }`. */
export const ontoOnce = (args, cwd, log, onNode = undefined) =>
  new Promise((done) => {
    const child = spawn('onto', args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    const out = createOntoOutput();
    let told = false;
    const tell = () => {
      const node = told ? undefined : out.node();
      if (!node) return;
      told = true;
      onNode?.(node);
    };
    child.stdout.on('data', (chunk) => {
      out.add(chunk);
      tell();
      log.write(chunk);
    });
    child.stderr.on('data', (chunk) => {
      out.add(chunk, { err: true });
      tell();
      log.write(chunk);
    });
    child.on('error', (error) => done({ status: 1, stderr: String(error), tail: String(error) }));
    child.on('close', (status) => done({ status: status ?? 1, ...out.result() }));
  });

/**
 * Each task's first progress counter anywhere in `onto top --json`'s answer, by task: one the job counted itself, never
 * onto's time bar (seconds against the timeout or an expectation, marked by its `estimate`).
 */
export const progressOfTop = (top) => {
  const found = new Map();
  const walk = (o) => {
    if (Array.isArray(o)) return o.forEach(walk);
    if (!o || typeof o !== 'object') return;
    const first = Array.isArray(o.progress) ? o.progress.find((p) => p && p.estimate === undefined) : null;
    if (typeof o.task === 'string' && first && Number.isFinite(first.done) && Number.isFinite(first.total)) {
      found.set(o.task, { done: first.done, total: first.total });
    }
    Object.values(o).forEach(walk);
  };
  walk(top);
  return found;
};

/**
 * The runner interface, as onto answers it:
 *
 * - `places` (optional), true when the runner picks each job's node itself as the job starts: skulkr then names no
 *   node, bounds only how many jobs run at once (`concurrency`), and reads where each ran from `run`'s `node`.
 * - `run(job, { cwd, log, onNode })` launches one job, tells `onNode` its node once it is known, and answers `{ status, busy, refused, noRoom, node? }`: `busy` when the node's
 *   tree is in use and nothing ran (the caller waits and tries again); `refused` when the node turned it away as quiet
 *   or unavailable before anything ran (the caller tries another node); `noRoom` when no node had room for a tree and
 *   nothing ran (the caller waits a minute, without counting it as a failed launch); `node`, where it ran, when the
 *   runner placed it. `job` is `{ kind, node?, tree, ref?, task,
 *   about, expect, timeout, icon?, gui?, out, to, env?, shell }`: `kind` `review` | `fix` | `test`; `tree` the node
 *   tree's name; `ref` the commit the tree syncs against; `expect` a duration or `none`; `timeout` a duration;
 *   `out` the directory in the tree brought back into the local directory `to`; `shell` a bash script.
 * - `unavailableNodes()` answers the nodes the runner reports as quiet or unavailable now, as a Set.
 * - `jobs(sinceIso)` answers the runner's jobs running now or started since then, each
 *   `{ task, node, state, started, finished? }`, or `[]` when it cannot say.
 * - `spare()` (optional) answers how much of its capacity is idle now, `{ coresFree, cores }`, or null when it cannot
 *   say.
 * - `progress(running?)` (optional) answers each running job's own count of its work by its task, a Map of `{ done, total }`
 *   (its first counter: a reviewer's files read, a fixer's commits of its findings), empty when it cannot say. A runner
 *   may add `checks` and `tests`, each `{ done, total, failed }`, and `now`, the job's latest `skulkr:` line
 *   `{ text, at }`, as the local runner does.
 * - `refresh(since)` (optional) fetches the listings `jobs` and `progress` answer from now, for a runner that keeps them.
 */
/** `onto top --json`'s fleet totals as `{ coresFree, cores }`, or null where it gives none. */
export const spareOfTop = (top) => {
  const fleet = top?.fleet;
  return Number.isFinite(fleet?.cores) && Number.isFinite(fleet?.cores_free) ? { coresFree: fleet.cores_free, cores: fleet.cores } : null;
};

/** How long one job listing answers for: the dashboard asks on every poll, and onto takes seconds to list. */
export const JOBS_TTL_MS = 10_000;

/**
 * How old a listing `skulkr map --cached-jobs` takes as it is: any age, since `skulkr fetch` refreshes it, and a pegged
 * node can make every call time out for minutes (2026-11-25), when a build asking itself would wait and get nothing.
 */
export const CACHED_TTL_MS = Infinity;

/**
 * `fetch(hours)`, onto's job listing for the last `hours`, answered from its last call for `ttlMs` when that call
 * covered as much (unless `force`), and from its last good answer when a call throws: a listing that times out under
 * load would otherwise blank every running lane.
 */
export const keptJobs = (fetch, { now = Date.now, store = memoryStore(), ttlMs = JOBS_TTL_MS } = {}) => (hours, { force = false } = {}) => {
  const last = store.read();
  // With no ttl, any kept listing stands: a window an hour short of `hours` misses no running job.
  if (!force && last && (ttlMs === Infinity || (last.hours >= hours && now() - last.at < ttlMs))) return last.jobs;
  try {
    const jobs = fetch(hours);
    store.write({ hours, at: now(), jobs });
    return jobs;
  } catch {
    return last?.jobs ?? [];
  }
};

/** A store for {@link keptJobs} that lives as long as the process. */
export const memoryStore = () => {
  let kept = null;
  return { read: () => kept, write: (v) => { kept = v; } };
};

/**
 * A store for {@link keptJobs} in one file, so the `skulkr map` a dashboard spawns per build keeps the last listing past
 * its own exit. One file, overwritten on every good listing.
 */
export const fileStore = (path) => ({
  read: () => readJson(path) ?? null,
  write: (v) => {
    try {
      writeJson(path, v);
    } catch {
      // A listing that cannot be kept is still answered.
    }
  },
});

/**
 * How long the fleet's listings may take before the last kept one stands in. Each asks every node, so one asleep or
 * stalled node holds it until onto's own deadline; a dashboard's map build waits on both, and its server kills a build
 * that runs long, which kept the page on an old map for as long as the node stayed slow (2026-11-24).
 */
const JOBS_TIMEOUT_MS = 15_000;
const TOP_TIMEOUT_MS = 8_000;
const REFRESH_TIMEOUT_MS = 60_000;
/**
 * How long `onto top` waits for each node when asked for progress: a pegged node took 8 s, holding every map build for
 * a progress counter (2026-11-25); missing it costs that node's counters until the next listing.
 */
const TOP_NODE_TIMEOUT = '2s';

/** Where the onto runner keeps its last job listing and its last `onto top` frame. */
const CACHE_DIR = join(process.env.XDG_CACHE_HOME ?? join(homedir(), '.cache'), 'skulkr');
const JOBS_CACHE = join(CACHE_DIR, 'onto-jobs.json');
const TOP_CACHE = join(CACHE_DIR, 'onto-top.json');

/** With `ttlMs`, how old a kept listing it answers from may be: {@link JOBS_TTL_MS} unless given. */
export const createOntoRunner = (_cfg, { ttlMs = JOBS_TTL_MS } = {}) => {
  // A refresh waits longer than a build would: nothing waits on it.
  let jobsTimeout = JOBS_TIMEOUT_MS;
  const listed = keptJobs((hours) => {
    const out = execFileSync('onto', ['jobs', '--json', '--since', `${hours}h`, '--limit', '1000'],
      { encoding: 'utf8', timeout: jobsTimeout, stdio: ['ignore', 'pipe', 'ignore'] });
    return (JSON.parse(out).jobs ?? []).filter((j) => j.state === 'running' || j.finished);
  }, { store: fileStore(JOBS_CACHE), ttlMs });
  // A frame is kept as a listing of no hours, so any ask is covered by it.
  const top = keptJobs(() => {
    const out = execFileSync('onto', ['top', '--json', '--once', '--timeout', TOP_NODE_TIMEOUT],
      { encoding: 'utf8', timeout: TOP_TIMEOUT_MS, stdio: ['ignore', 'pipe', 'ignore'] });
    return JSON.parse(out);
  }, { store: fileStore(TOP_CACHE), ttlMs });
  const hoursSince = (since) => {
    const hours = Math.max(1, Math.ceil((Date.now() - Date.parse(since)) / 3_600_000) + 1);
    return Number.isFinite(hours) ? hours : 24;
  };
  return {
  // Unpinned, a job waits in onto's queue and starts on whichever node has room first, so no one busy machine
  // holds it; each node's own policy (`onto set --refuse`, `--quiet`, `--weight`) says what it takes.
  places: true,
  run: async (job, { cwd, log, onNode }) => launchOf(await ontoOnce(ontoArgs(job), cwd, log, onNode)),
  // onto places each job where there is room, so no node needs ruling out here.
  unavailableNodes: () => new Set(),
  spare: () => {
    try {
      const out = execFileSync('onto', ['top', '--json', '--once'], { encoding: 'utf8', timeout: TOP_TIMEOUT_MS, stdio: ['ignore', 'pipe', 'ignore'] });
      return spareOfTop(JSON.parse(out));
    } catch {
      return null;
    }
  },
  progress: () => progressOfTop(top(0) ?? {}),
  jobs: (since) => listed(hoursSince(since)),
  /** Asks onto for both listings now and keeps them, for the job listing since `since` (`skulkr fetch`). */
  refresh: (since) => {
    jobsTimeout = REFRESH_TIMEOUT_MS;
    listed(hoursSince(since), { force: true });
    top(0, { force: true });
  },
  };
};
