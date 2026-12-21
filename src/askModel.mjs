/** One question to the `match` role's agent, which has no tools, outside any round: what `categorize` and `causes` ask. */
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { JOB_IN, JOB_OUT } from './config.mjs';
import { agentFor } from './agent/index.mjs';

/**
 * Runs `stage`'s agent on `prompt` in `cwd`, spending `budgetUsd` at most, its prompt and output under `cwd`'s
 * `.skulkr/in` and `.skulkr/out` (its progress filter copied in first, which Codex's line always runs through);
 * `{ reply, record, costUsd }`.
 */
export const runStage = (cfg, stage, prompt, { cwd, budgetUsd = 1 }) => {
  const agent = agentFor(cfg, stage);
  mkdirSync(join(cwd, JOB_OUT), { recursive: true });
  for (const { from, at } of agent.progress?.copies?.() ?? []) {
    mkdirSync(dirname(join(cwd, at)), { recursive: true });
    copyFileSync(from, join(cwd, at));
  }
  const promptFile = `${JOB_IN}/prompt.md`;
  mkdirSync(join(cwd, JOB_IN), { recursive: true });
  writeFileSync(join(cwd, promptFile), prompt);
  spawnSync('bash', ['-c', agent.line(cfg, stage, { promptFile, budgetUsd, stdin: true })], { cwd, stdio: 'ignore' });
  const raw = existsSync(join(cwd, JOB_OUT, agent.resultFile)) ? readFileSync(join(cwd, JOB_OUT, agent.resultFile), 'utf8') : '';
  const { reply, record } = agent.resultOf(raw, { cfg, role: stage });
  return { reply, record, costUsd: record?.costUsd ?? 0 };
};

/** Runs `stage`'s agent (`match`, `causes`, `categorize`) on `prompt` in a scratch directory, spending `budgetUsd` at
 *  most; `{ reply, costUsd }`. */
export const askModel = (cfg, prompt, { budgetUsd = 1, stage = 'match' } = {}) => {
  const dir = mkdtempSync(join(tmpdir(), 'skulkr-ask-'));
  try {
    const { reply, costUsd } = runStage(cfg, stage, prompt, { cwd: dir, budgetUsd });
    return { reply, costUsd };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

/** The JSON object in `reply`, which may wrap it in prose; throws where there is none. */
export const jsonIn = (reply) => {
  const m = /\{[\s\S]*\}/.exec(reply);
  if (!m) throw new Error('no JSON object in the reply');
  return JSON.parse(m[0]);
};

const clip = (text, n) => (text && text.length > n ? `${text.slice(0, n)}…` : text ?? '');

/** A registry defect on one line of a prompt: `id | claim | cause | scenario`. */
export const defectLine = (e) =>
  [e.id, clip(e.claim, 240), clip(e.triage?.cause, 200), clip(e.triage?.scenario, 300)].map((s) => String(s).replace(/\s+/g, ' ')).join(' | ');
