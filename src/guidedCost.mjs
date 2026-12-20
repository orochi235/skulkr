/**
 * What a guided fix batch's fixer cost. The fixer is a Claude Code subagent skulkr never started, so its transcript is
 * found by what it worked on: a subagent transcript begun after the batch opened whose most-named worktree is the
 * batch's. `--agent <id>` names it outright.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { configDirsOf, transcriptAt, transcriptCostOf } from './agentCost.mjs';
import { codexStretchCostOf, codexThreadOf, nextOpenedBy } from './codexCost.mjs';
import { CLOSING_VERDICTS } from './defectCost.mjs';
import { areaOf } from './fixRun.mjs';

const TREE = /\.worktrees\/([\w.-]+)/g;
/** How long before the batch opened a fixer's transcript may begin: a fixer is often started just ahead of it. */
const LEAD_MS = 10 * 60_000;

/** When `path` last changed, in ms; undefined for one gone since it was listed. */
const mtimeOf = (path) => {
  try {
    return statSync(path).mtimeMs;
  } catch {
    return undefined;
  }
};

/** Every subagent transcript under `env`'s config directories changed since `since` (ms). */
const subagentTranscriptsSince = (since, env) => configDirsOf(env).flatMap((dir) => {
  const projects = join(dir, 'projects');
  if (!existsSync(projects)) return [];
  return readdirSync(projects, { withFileTypes: true }).filter((p) => p.isDirectory()).flatMap((p) =>
    readdirSync(join(projects, p.name), { withFileTypes: true }).filter((s) => s.isDirectory()).flatMap((s) => {
      const sub = join(projects, p.name, s.name, 'subagents');
      if (!existsSync(sub)) return [];
      return readdirSync(sub).filter((f) => f.endsWith('.jsonl')).map((f) => join(sub, f)).filter((f) => (mtimeOf(f) ?? -Infinity) >= since);
    }));
});

/** The worktree `text` names most, by directory name; undefined when it names none. */
export const mainTreeOf = (text) => {
  const counts = new Map();
  for (const [, name] of text.matchAll(TREE)) counts.set(name, (counts.get(name) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
};

/** When the transcript `text` began, in ms, from its first timestamped record; NaN for none. */
const beganOf = (text) => Date.parse(/"timestamp":"([^"]+)"/.exec(text)?.[1] ?? '');

/**
 * The transcripts of the fixers of the batch opened at `opened` (ms) in worktree `tree`: those begun since shortly
 * before it opened whose most-named worktree is `tree`.
 */
export const fixerTranscriptsOf = (tree, opened, env = process.env) => {
  const name = basename(tree);
  return subagentTranscriptsSince(opened, env).filter((path) => {
    const text = readFileSync(path, 'utf8');
    return beganOf(text) >= opened - LEAD_MS && mainTreeOf(text) === name;
  });
};

/**
 * What guided batch `guide` cost, in dollars: for a batch a Codex session guided (its `fix.log` says so), what that
 * thread spent from the batch's opening until `until` (ms, now by default) or until it opened another batch, priced by
 * `codexPrices`; otherwise its fixers' transcripts priced by `prices`, or subagent `agent`'s when named. Null when none
 * is found, so a reader shows its cost as unknown rather than free. `jobDir` is the batch's job directory
 * (`fix-<N>/jobs/<area>~b<n>`), whose `guided.json` was written when it opened.
 * @param {{ guide: { tree: string, n?: number }, jobDir: string, guidedFile: string, prices: Record<string, any>, codexPrices?: Record<string, any>, agent?: string, until?: number, env?: NodeJS.ProcessEnv }} options
 * @returns {number | null}
 */
export const guidedCostOf = ({ guide, jobDir, guidedFile, prices, codexPrices, agent, until, env = process.env }) => {
  const opened = statSync(join(jobDir, guidedFile)).birthtimeMs;
  const thread = agent ? null : codexThreadOf(readHead(join(jobDir, 'fix.log')));
  if (thread) {
    const runDir = dirname(dirname(jobDir));
    const n = guide.n ?? Number(/~b(\d+)$/.exec(jobDir)?.[1]);
    const to = Math.min(until ?? Date.now(), nextOpenedBy(dirname(runDir), thread, opened, basename(runDir), n));
    return codexStretchCostOf({ id: thread, from: opened, to, prices: codexPrices, env });
  }
  const paths = agent
    ? [transcriptAt(agent, { session: env.CLAUDE_CODE_SESSION_ID, env })].filter(Boolean)
    : fixerTranscriptsOf(guide.tree, opened, env);
  if (agent && paths.length === 0) throw new Error(`no transcript for subagent ${agent}; --agent wants the id the Agent tool gave back`);
  if (paths.length === 0) return null;
  return paths.reduce((sum, p) => sum + transcriptCostOf(p, prices).costUsd, 0);
};

/** A file's first 200 characters, or '' where there is none. */
const readHead = (path) => {
  try {
    return readFileSync(path, 'utf8').slice(0, 200);
  } catch {
    return '';
  }
};

/**
 * What the batch guided run `record` has open on area `id` has cost its fixers so far: null when it has none open (its
 * batches are all recorded) or no fixer's transcript is found yet. `runDir` is the run's directory, `fix-<N>`.
 */
export const openBatchCostOf = (cfg, runDir, id, record, env = process.env) => {
  const n = record?.guide?.n;
  if (n == null || (areaOf(record, id)?.batches ?? []).some((b) => b.n === n) || !cfg.claude?.prices) return null;
  const jobDir = join(runDir, 'jobs', `${id}~b${n}`);
  const guide = existsSync(join(jobDir, 'guided.json')) ? JSON.parse(readFileSync(join(jobDir, 'guided.json'), 'utf8')) : null;
  if (!guide?.tree) return null;
  try {
    return guidedCostOf({ guide, jobDir, guidedFile: 'guided.json', prices: cfg.claude.prices, codexPrices: cfg.codex?.prices, env });
  } catch {
    return null;
  }
};

/**
 * Guided group members' shares of their one session's cost `total`, in dollars, by the defects each member's batch
 * closed (`verdicts`, one list a member, closing as `CLOSING_VERDICTS` says, as `costOf` counts): every member's
 * transcript search finds the shared worktree's one fixer, so each reads the whole. A session that closed nothing
 * splits by the defects each held.
 */
export const groupSharesOf = (total, verdicts) => {
  const closed = verdicts.map((v) => v.filter((x) => CLOSING_VERDICTS.has(x.verdict)).length);
  const by = closed.some((k) => k > 0) ? closed : verdicts.map((v) => v.length);
  const all = by.reduce((n, k) => n + k, 0);
  return by.map((k) => (all ? (total * k) / all : 0));
};

/**
 * What the running fixer of area `area`'s batch `key` (`b2`) has spent so far, in dollars: its `claude -p` session's
 * transcript under `configDir`'s projects, the one begun since the job `since` (ISO) that reads the batch's input
 * directory, `.skulkr/in/<area>~<key>/`, priced by `prices`. Null where no such transcript is found or a model has no
 * price: a batch's cost is otherwise known only once it ends (Mike, 2026-12-19: "spend doesn't show up on active fix
 * widgets").
 */
export const runningFixerCostOf = ({ configDir, prices, area, key, since }) => {
  const projects = configDir ? join(configDir, 'projects') : undefined;
  const from = Date.parse(since);
  if (!projects || !prices || !existsSync(projects) || Number.isNaN(from)) return null;
  const marker = `.skulkr/in/${area}~${key}/`;
  for (const p of readdirSync(projects, { withFileTypes: true })) {
    if (!p.isDirectory()) continue;
    const dir = join(projects, p.name);
    if ((mtimeOf(dir) ?? -Infinity) < from) continue;
    for (const f of readdirSync(dir)) {
      if (!f.endsWith('.jsonl')) continue;
      const path = join(dir, f);
      if ((mtimeOf(path) ?? -Infinity) < from || !readFileSync(path, 'utf8').includes(marker)) continue;
      try {
        return transcriptCostOf(path, prices).costUsd;
      } catch {
        return null;
      }
    }
  }
  return null;
};
