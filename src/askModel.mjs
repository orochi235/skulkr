/** One question to the `match` role's agent, which has no tools, outside any round: what `categorize` and `causes` ask. */
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { copyFileSync, createWriteStream, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { JOB_IN, JOB_OUT } from './config.mjs';
import { agentFor } from './agent/index.mjs';
import { readJson } from './json.mjs';
import { OVERAGE } from './progress.mjs';
import { pinAccount } from './account.mjs';
import { quotaHoldOf, quotaLines, waitForQuota } from './quotaGate.mjs';
import { LOCAL, accountOf, holdPathOf, recordReading } from './quotaStore.mjs';

/**
 * Runs `stage`'s agent on `prompt` in `cwd`, spending `budgetUsd` at most, its prompt and output under `cwd`'s
 * `.skulkr/in` and `.skulkr/out` (its progress filter copied in first, which Codex's line always runs through);
 * `{ reply, record, costUsd }`. With `files`, the line streams through the filter as a reviewer's does, printing what the
 * model says and reads and how many of `files` it has opened.
 */
const stageShellIn = (cfg, stage, prompt, { cwd, budgetUsd, files = null }) => {
  const agent = agentFor(cfg, stage);
  mkdirSync(join(cwd, JOB_OUT), { recursive: true });
  for (const { from, at } of agent.progress?.copies?.() ?? []) {
    mkdirSync(dirname(join(cwd, at)), { recursive: true });
    copyFileSync(from, join(cwd, at));
  }
  const promptFile = `${JOB_IN}/prompt.md`;
  mkdirSync(join(cwd, JOB_IN), { recursive: true });
  writeFileSync(join(cwd, promptFile), prompt);
  const listed = `${JOB_IN}/files.txt`;
  if (files) writeFileSync(join(cwd, listed), `${files.join('\n')}\n`);
  const resultOf = () => {
    if (agent.quota) recordReading(accountOf(cfg), readJson(join(cwd, JOB_OUT, 'quota.json')), Date.now());
    const raw = existsSync(join(cwd, JOB_OUT, agent.resultFile)) ? readFileSync(join(cwd, JOB_OUT, agent.resultFile), 'utf8') : '';
    const { reply, record } = agent.resultOf(raw, { cfg, role: stage });
    return { reply, record, costUsd: record?.costUsd ?? 0 };
  };
  return { shell: agent.line(cfg, stage, { promptFile, budgetUsd, stdin: true, holdFile: holdPathOf(cfg) ?? undefined, ...(files ? { progress: listed } : {}) }), resultOf };
};

/** `runStage` blocking, for a question asked with no tools (`askModel`). It cannot wait, so near its account's limit it throws why. */
const runStageSync = (cfgIn, stage, prompt, { cwd, budgetUsd = 1 }) => {
  const cfg = pinAccount(cfgIn);
  const held = quotaHoldOf(cfg, agentFor(cfg, stage), { node: LOCAL });
  if (held) throw new Error(`${stage}: ${held}`);
  const { shell, resultOf } = stageShellIn(cfg, stage, prompt, { cwd, budgetUsd });
  spawnSync('bash', ['-c', shell], { cwd, stdio: 'ignore' });
  const got = resultOf();
  if (got.record?.subtype === OVERAGE) throw new Error(`${stage}: stopped, since its account went into usage overage, which is billed`);
  return got;
};

/** Runs `stage`'s agent as `runStageSync` does, in a process group of its own handed to `onChild` (a `{ kill() }` that
 *  ends the whole group), so a stop signal can end the model with the job; resolves once it exits. Near its account's
 *  limit it waits first, saying so to `say`, and one stopped in overage waits and runs again. `logFile` keeps what it
 *  prints as it works, streamed over `files` (`stageShellIn`), less its quota lines, each recorded as it comes.
 *  `onAccount` hears the config directory each try runs under.
 *  @param {any} cfgIn @param {string} stage @param {string} prompt
 *  @param {{ cwd: string, budgetUsd?: number, files?: string[], logFile?: string, onChild?: (child: { kill: () => void }) => void, onAccount?: (dir: string) => void, say?: (line: string) => void }} opts
 *  @returns {Promise<{ reply: string, record: any, costUsd: number }>} */
export const runStage = async (cfgIn, stage, prompt, { cwd, budgetUsd = 1, files, logFile, onChild = () => {}, onAccount = () => {}, say = () => {} }) => {
  for (let unheld = 0; ;) {
    const quota = await waitForQuota(cfgIn, agentFor(cfgIn, stage), { node: LOCAL, say, label: stage });
    // Its account from here until it ends, whatever the agents table names meanwhile.
    const cfg = pinAccount(cfgIn);
    if (agentFor(cfg, stage).quota) onAccount(accountOf(cfg).configDir);
    let ran = false;
    try {
      const { shell, resultOf } = stageShellIn(cfg, stage, prompt, { cwd, budgetUsd, files: logFile ? files ?? [] : null });
      const child = spawn('bash', ['-c', logFile ? `exec 2>&1; ${shell}` : shell], { cwd, stdio: ['ignore', logFile ? 'pipe' : 'ignore', 'ignore'], detached: true });
      ran = true;
      onChild({ kill: () => { try { process.kill(-/** @type {number} */ (child.pid), 'SIGTERM'); } catch { /* already gone */ } } });
      const ended = once(child, 'exit');
      await Promise.all([ended, ...(child.stdout && logFile
        ? [pipeline(child.stdout, quotaLines((r) => recordReading(accountOf(cfg), r, Date.now())), createWriteStream(logFile, { flags: 'a' }))]
        : [])]);
      const got = resultOf();
      if (got.record?.subtype !== OVERAGE) return got;
      // As `dispatch` does: with no hold to wait for, one more try is all it gets.
      if (!quotaHoldOf(cfg, agentFor(cfg, stage), { node: LOCAL }) && ++unheld > 1) throw new Error(`${stage}: stopped twice, since its account went into usage overage, which is billed`);
      say(`${stage}: stopped, since its account went into usage overage, which is billed; it runs again once that is cleared`);
    } finally {
      quota.release(ran);
    }
  }
};

/** Runs `stage`'s agent (`match`, `causes`, `categorize`) on `prompt` in a scratch directory, spending `budgetUsd` at
 *  most; `{ reply, costUsd }`. */
export const askModel = (cfg, prompt, { budgetUsd = 1, stage = 'match' } = {}) => {
  const dir = mkdtempSync(join(tmpdir(), 'skulkr-ask-'));
  try {
    const { reply, costUsd } = runStageSync(cfg, stage, prompt, { cwd: dir, budgetUsd });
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
