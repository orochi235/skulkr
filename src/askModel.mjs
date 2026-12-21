/** One question to the `match` role's agent, which has no tools, outside any round: what `categorize` and `causes` ask. */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { JOB_OUT } from './config.mjs';
import { agentFor } from './agent/index.mjs';

/** Runs `stage`'s agent (`match`, `causes`, `categorize`) on `prompt` in a scratch directory, spending `budgetUsd` at
 *  most; `{ reply, costUsd }`. */
export const askModel = (cfg, prompt, { budgetUsd = 1, stage = 'match' } = {}) => {
  const dir = mkdtempSync(join(tmpdir(), 'skulkr-ask-'));
  try {
    mkdirSync(join(dir, JOB_OUT), { recursive: true });
    writeFileSync(join(dir, 'prompt.md'), prompt);
    const agent = agentFor(cfg, stage);
    spawnSync('bash', ['-c', agent.line(cfg, stage, { promptFile: 'prompt.md', budgetUsd, stdin: true })], { cwd: dir, stdio: 'ignore' });
    const raw = existsSync(join(dir, JOB_OUT, agent.resultFile)) ? readFileSync(join(dir, JOB_OUT, agent.resultFile), 'utf8') : '';
    const { reply, record } = agent.resultOf(raw, { cfg, role: stage });
    return { reply, costUsd: record?.costUsd ?? 0 };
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
