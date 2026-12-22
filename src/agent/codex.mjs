/**
 * The Codex CLI agent, for reviewers, matchers and fixers: each job runs `codex exec --json` on its prompt file in the
 * `workspace-write` sandbox (a job's tree is thrown away, and only `.skulkr/out` comes home), its events filtered to
 * `codex.jsonl`. Codex reports tokens but no dollars and takes no budget, so a job is priced from the `codex` block's
 * `prices`, by the model the agents table names for its stage, and bounded only by its timeout. The interface every
 * agent answers is documented in `index.mjs`.
 */
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JOB_IN, JOB_OUT } from '../config.mjs';
import { q } from '../text.mjs';
import { weightedTokens } from '../usage.mjs';
import { clock24Of, unreadResetFor, wallClockAfter } from './limits.mjs';
import { effortOf, kindOf, modelOf, stageOf } from './stages.mjs';

const RESULT = 'codex.jsonl';
const PROGRESS_IN = `${JOB_IN}/codexProgress.mjs`;

/** Why the config cannot run `role` on Codex, or '' when it can. */
const problemFor = (cfg, role) => {
  const stage = stageOf(role);
  if (kindOf(stage) === 'scan') return `codex runs no ${stage} jobs`;
  const model = modelOf(cfg, stage);
  if (!model) return `codex needs a model for ${stage} in the agents table, the model its jobs are priced as (\`skulkr agents set ${stage} --harness codex --model …\`)`;
  if (!cfg.codex.prices?.[model]) return `codex needs \`codex.prices['${model}']\`, { input, cachedInput, output } in dollars per million tokens`;
  return '';
};

/** Runs `codex exec` on `promptFile` as `role`, stopped by an alarm before the runner's timeout, through the progress filter. */
const line = (cfg, role, { promptFile, progress = '' }) => {
  const c = cfg.codex;
  const stage = stageOf(role);
  const effort = effortOf(cfg, stage);
  return [
    ...(c.home ? [`CODEX_HOME=${c.home}`] : []),
    `perl -e 'alarm shift; exec @ARGV' ${c.timeoutMin * 60}`,
    `codex exec --json --ephemeral --sandbox ${kindOf(stage) === 'read' ? 'read-only' : 'workspace-write'} --skip-git-repo-check`,
    // The sandbox keeps `.git` read-only even in its workspace, and a fixer commits; a worktree's lives in the common dir.
    ...(kindOf(stage) === 'edit' ? ['--add-dir "$(git rev-parse --path-format=absolute --git-common-dir)"'] : []),
    ...(c.ignoreUserConfig ? ['--ignore-user-config'] : []),
    '--model', q(modelOf(cfg, stage)), ...(effort ? ['-c', q(`model_reasoning_effort="${effort}"`)] : []),
    '"$(cat', `${q(promptFile)})"`, '< /dev/null',
    `2> ${JOB_OUT}/codex.err | node ${PROGRESS_IN} ${progress ? `${progress} ` : ''}${JOB_OUT}/${RESULT}; echo "\${PIPESTATUS[0]}" > ${JOB_OUT}/exit`,
  ].join(' ');
};

/** `{ reply, record, error }` from the kept events: the last message, and the turn's usage priced from `cfg`. */
/** @param {string} raw @param {{ cfg?: any, role?: string }} [job] */
const resultOf = (raw, { cfg, role = 'review' } = {}) => {
  const events = String(raw ?? '').split('\n').flatMap((l) => {
    try {
      return [JSON.parse(l)];
    } catch {
      return [];
    }
  });
  const messages = events.filter((e) => e.type === 'item.completed' && e.item?.type === 'agent_message');
  const done = events.findLast((e) => e.type === 'turn.completed');
  const failed = events.find((e) => e.type === 'turn.failed' || e.type === 'error');
  const u = done?.usage ?? {};
  const cached = u.cached_input_tokens ?? 0;
  const tokens = {
    input: Math.max(0, (u.input_tokens ?? 0) - cached),
    output: u.output_tokens ?? 0,
    cacheWrite5m: u.cache_write_input_tokens ?? 0,
    cacheWrite1h: 0,
    cacheRead: cached,
  };
  const model = cfg ? modelOf(cfg, stageOf(role)) : undefined;
  const price = model && cfg.codex.prices?.[model];
  const costUsd = price ? ((tokens.input + tokens.cacheWrite5m) * price.input + tokens.cacheRead * price.cachedInput + tokens.output * price.output) / 1e6 : 0;
  return {
    // A failed turn's reply is why it failed, so a usage limit's message reaches `limitResetOf`.
    reply: String((failed ? failed.error?.message ?? failed.message : null) ?? messages.at(-1)?.item.text ?? ''),
    error: Boolean(failed),
    record: {
      models: model ? [model] : [],
      tokens,
      weightedTokens: weightedTokens(tokens),
      costUsd,
      durationMs: 0,
      turns: messages.length,
      terminalReason: failed ? 'failed' : done ? 'completed' : raw ? 'unknown' : 'no envelope',
      subtype: undefined,
      budgetHit: false,
    },
  };
};

/**
 * When the usage limit a failed turn reports resets, or null for one that reports none: `Try again at <when>`, a date
 * and time, or a time alone (today on this machine's clock, or tomorrow once it has passed).
 */
const limitResetOf = (reply, now) => {
  if (!/hit your usage limit/i.test(reply)) return null;
  const when = /try again at ([^.\n]+?)\.?(?:\n|$)/i.exec(reply)?.[1].replace(/(\d)(?:st|nd|rd|th)\b/g, '$1').trim();
  if (!when) return unreadResetFor(now);
  const dated = Date.parse(when);
  if (Number.isFinite(dated) && /\d{4}|[a-z]{3}/i.test(when.replace(/\b[ap]m\b/i, ''))) return new Date(Math.max(dated, now.getTime()));
  const m = /(\d{1,2})(?::(\d{2}))?\s*([ap]m)/i.exec(when);
  if (!m) return unreadResetFor(now);
  const [hour, minute] = clock24Of(m[1], m[2], m[3]);
  return wallClockAfter(now, hour, minute);
};

export const codex = {
  name: 'codex',
  instructions: 'AGENTS.md',
  coAuthor: 'Codex <noreply@openai.com>',
  resultFile: RESULT,
  progress: {
    copies: () => [
      { from: fileURLToPath(new URL('../codexProgress.mjs', import.meta.url)), at: PROGRESS_IN },
      // The fixer filter counts commits with the Claude filter's code, imported beside it.
      { from: fileURLToPath(new URL('../progress.mjs', import.meta.url)), at: `${JOB_IN}/progress.mjs` },
    ],
    at: PROGRESS_IN,
  },
  problemFor,
  line,
  resultOf,
  limitResetOf,
  // Codex reports no cache tiers, so nothing shows whether a job ran on plan usage or metered.
  meteredOf: () => false,
  /** The `codex` block's brief for `role` (`reviewer`, …), else the shipped one for Codex, else none, so the config's. */
  briefPath: (cfg, role) => {
    if (cfg.codex.briefs?.[role]) return resolve(cfg.file ? dirname(cfg.file) : process.cwd(), cfg.codex.briefs[role]);
    const shipped = fileURLToPath(new URL(`../../briefs/codex/${role}.md`, import.meta.url));
    return existsSync(shipped) ? shipped : undefined;
  },
  timeoutMin: (cfg) => cfg.codex.timeoutMin,
  reviewExpect: (cfg) => cfg.codex.reviewExpect,
};
