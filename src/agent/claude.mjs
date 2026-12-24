/**
 * The Claude Code agent: each model job runs `claude -p` on its prompt file, and its result envelope
 * (the progress filter's copy of the stream's result event) is the job's reply and usage.
 * Its settings are the config's `claude` block, each stage's model and effort the agents table's. The interface every
 * agent answers is documented in `index.mjs`.
 */
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JOB_IN, JOB_OUT } from '../config.mjs';
import { q } from '../text.mjs';
import { accountOf, holdsOff, quotaDir } from '../quotaStore.mjs';
import { weightedTokens } from '../usage.mjs';
import { clock24Of, unreadResetFor, wallClockAfter } from './limits.mjs';
import { effortOf, kindOf, modelOf, settingOf, stageOf } from './stages.mjs';

const RESULT = 'claude.json';
/** Where a job leaves its `claude` process's pid. */
const PID = `${JOB_OUT}/claude.pid`;
/** The progress filter, copied into each frozen tree's `.skulkr/in` so a node runs the one this run ships. */
const PROGRESS_IN = `${JOB_IN}/progress.mjs`;
const GUARD_IN = `${JOB_IN}/noPatternKill.mjs`;

/** A job's own settings, which load whatever `--setting-sources` leaves out: the kill guard, on every Bash call. Any
 *  failure to run it refuses the call, since only exit 2 does. */
const SETTINGS = JSON.stringify({
  hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: `node "$CLAUDE_PROJECT_DIR/${GUARD_IN}" --hook || exit 2` }] }] },
});

/** The guard's rule, in every job's prompt: a job reads none of its user's own instructions. */
const KILL_RULE = 'Never kill a process by name, pattern, or lookup: no pkill, no killall, no kill fed by pgrep, ps, or lsof. '
  + 'This machine runs the user’s own work and other jobs, and such a kill takes them down too. '
  + 'Kill only a process you started, by the PID you saved when you started it.';

const model = (name) => (name ? ['--model', name] : []);
const effort = (level) => (level ? ['--effort', level] : []);

/** The flags that set what `stage` may do, by its kind, and its model and effort, by its row in the agents table;
 *  `denied`, refused to every stage, joins each kind's own refusals. */
const stageFlags = (cfg, stage) => {
  const c = cfg.claude;
  const deny = (own) => {
    const all = [...own, ...(c.denied ?? [])];
    return all.length ? ['--disallowedTools', q(all.join(','))] : [];
  };
  const tuned = [...model(modelOf(cfg, stage)), ...effort(effortOf(cfg, stage))];
  const kind = kindOf(stage);
  if (kind === 'review') return ['--allowedTools', q(c.reviewTools.join(',')), ...deny(c.reviewDenied), ...tuned];
  // A read job opens the code a reviewer may, and writes nothing, not even under `.skulkr/out`.
  if (kind === 'read') return ['--allowedTools', q(c.reviewTools.filter((t) => !/^(Write|Edit)\(/.test(t)).join(',')), ...deny(c.reviewDenied), ...tuned];
  if (kind === 'answer') return [...deny(['Bash', 'Edit', 'Write', 'Task', 'Agent']), ...tuned];
  if (kind === 'edit') return ['--dangerously-skip-permissions', ...deny(c.fixDenied ?? []), ...tuned];
  throw new Error(`claude runs no ${stage} jobs`);
};

/**
 * Runs `claude -p` on `promptFile` as `role`, stopped by an alarm before the runner's timeout so what it wrote still
 * comes home. It streams through the progress filter, which prints onto progress lines (`progress`, its arguments before the result
 * path; without them it counts nothing), reports the account's limits, and writes the envelope `--output-format json` would.
 * Unless the run allows metered usage (`quota.guard` false), its account is never held, or quota is off, the filter also stops it in overage: its own stream's, or
 * one another job here recorded in `holdFile`. `perl` leaves its pid, which `exec` keeps, for that.
 * @param {any} cfg @param {string} role
 * @param {{ promptFile: string, budgetUsd: number, progress?: string, stdin?: boolean, holdFile?: string }} job
 */
const line = (cfg, role, { promptFile, budgetUsd, progress, stdin = false, holdFile }) => {
  const c = cfg.claude;
  const guard = cfg.quota?.guard === false || !quotaDir() || holdsOff(accountOf(cfg)) ? '' : ` --pid ${PID}${holdFile ? ` --hold ${q(holdFile)}` : ''}`;
  const stage = stageOf(role);
  const ttl = settingOf(c.cacheTtl, stage);
  // Claude Code signs in to another account where the variable names `~/.claude` than where it is unset.
  const isPlainHome = c.configDir === '~/.claude' || c.configDir === join(homedir(), '.claude');
  return [
    ...(c.configDir && !isPlainHome ? [`CLAUDE_CONFIG_DIR=${c.configDir}`] : []),
    ...(ttl ? [`CLAUDE_CODE_PROMPT_CACHE_TTL=${ttl}`] : []),
    // A reviewer's write rule is relative to the working directory, which a `cd` would otherwise move.
    ...(['review', 'read'].includes(kindOf(stage)) ? ['CLAUDE_BASH_MAINTAIN_PROJECT_WORKING_DIR=1'] : []),
    ...(isPlainHome ? ['env -u CLAUDE_CONFIG_DIR'] : []),
    `perl -e 'open F, ">", shift; print F $$; close F; alarm shift; exec @ARGV' ${PID} ${c.timeoutMin * 60}`,
    // A prompt too large for one argument (a trial's preloaded files) goes in on stdin.
    ...(stdin ? ['claude -p', `< ${q(promptFile)}`] : ['claude -p "$(cat', `${q(promptFile)})"`]),
    '--output-format stream-json --verbose --strict-mcp-config',
    ...(c.settingSources ? [`--setting-sources ${c.settingSources}`] : []),
    `--settings ${q(SETTINGS)} --append-system-prompt ${q(KILL_RULE)}`,
    `--max-budget-usd ${budgetUsd}`, ...stageFlags(cfg, stage),
    `2> ${JOB_OUT}/claude.err | node ${PROGRESS_IN} ${progress || '--plain'}${guard} ${JOB_OUT}/${RESULT}; echo "\${PIPESTATUS[0]}" > ${JOB_OUT}/exit`,
  ].join(' ');
};

/** The envelope's fields as `{ reply, record, error }`; `record` lacks the job's own area, role and node. The envelope
 *  carries its own cost, so the job's config and role go unused. */
const resultOf = (raw) => {
  let env = {};
  try {
    env = raw ? JSON.parse(raw) : {};
  } catch {
    env = { result: raw };
  }
  const u = env.usage ?? {};
  const cacheCreation = u.cache_creation_input_tokens ?? 0;
  const cacheWrite1h = u.cache_creation?.ephemeral_1h_input_tokens ?? 0;
  const tokens = {
    input: u.input_tokens ?? 0,
    output: u.output_tokens ?? 0,
    cacheWrite5m: cacheCreation - cacheWrite1h,
    cacheWrite1h,
    cacheRead: u.cache_read_input_tokens ?? 0,
  };
  const reason = env.terminal_reason ?? env.subtype ?? (raw ? 'unknown' : 'no envelope');
  return {
    reply: String(env.report ?? env.result ?? ''),
    // A usage-limit refusal is an error reply: the job came home but did no work.
    error: env.is_error === true,
    record: {
      models: Object.keys(env.modelUsage ?? {}),
      tokens,
      weightedTokens: weightedTokens(tokens),
      costUsd: env.total_cost_usd ?? Object.values(env.modelUsage ?? {}).reduce((s, m) => s + (m.costUSD ?? 0), 0),
      durationMs: env.duration_ms ?? 0,
      turns: env.num_turns ?? 0,
      terminalReason: reason,
      subtype: env.subtype,
      budgetHit: /budget/i.test(`${env.subtype ?? ''} ${env.terminal_reason ?? ''}`),
    },
  };
};

/**
 * When the usage limit a reply reports resets, `now` or later, or null for a reply that reports none: `resets 6:30pm
 * (America/New_York)`, today in that zone, or tomorrow once that time has passed.
 */
const limitResetOf = (reply, now) => {
  if (!/\b(?:hit your|usage) [\w-]* ?limit\b/i.test(reply)) return null;
  const m = /resets (\d{1,2})(?::(\d{2}))?\s*(am|pm)(?: \(([\w/+-]+)\))?/i.exec(reply);
  if (!m) return unreadResetFor(now);
  const [hour, minute] = clock24Of(m[1], m[2], m[3]);
  return wallClockAfter(now, hour, minute, m[4]);
};

/**
 * Whether a job's usage record shows it ran metered: it wrote the prompt cache only on the five-minute tier, as a
 * session in usage overage does, where plan usage writes the hour's (README "Local mode"). A job that wrote no cache
 * shows nothing either way.
 */
const meteredOf = (record) => {
  const t = record?.tokens;
  return Boolean(t) && (t.cacheWrite5m ?? 0) > 0 && (t.cacheWrite1h ?? 0) === 0;
};

export const claude = {
  name: 'claude',
  instructions: 'CLAUDE.md',
  coAuthor: 'Claude Opus 5.5 <noreply@anthropic.com>',
  resultFile: RESULT,
  progress: {
    copies: () => [
      { from: fileURLToPath(new URL('../progress.mjs', import.meta.url)), at: PROGRESS_IN },
      { from: fileURLToPath(new URL('./noPatternKill.mjs', import.meta.url)), at: GUARD_IN },
    ],
    at: PROGRESS_IN,
  },
  line,
  resultOf,
  limitResetOf,
  meteredOf,
  quota: true,
  timeoutMin: (cfg) => cfg.claude.timeoutMin,
  reviewExpect: (cfg) => cfg.claude.reviewExpect,
  stdin: true,
};
