/**
 * The agents (harnesses) a model job can run, one per stage (`stages.mjs`): the config's `agents.<stage>`, else what the
 * stage ran on before slots (`agent`, `'claude'` or `{ review, match, fix }` by role; `saturate.matcher`). A job's
 * `role` is its stage or a dispatch role that names one (`review-A`, `match-T`, `review-verify`); an agent sets its
 * flags by the stage's kind and its model, effort and cache lifetime by the stage's chain. An agent answers:
 *
 * - `name`, and `resultFile`, what its job leaves under `.skulkr/out` for skulkr to read its reply and usage from;
 * - `line(cfg, role, { promptFile, budgetUsd, progress, stdin })`: the shell that runs it on `promptFile` as `role`,
 *   `stdin` asking for the prompt on stdin rather than as an argument where the agent can,
 *   within `budgetUsd`, writes `resultFile`, and writes its exit status to `exit`;
 *   `progress`, when given, is the progress filter's arguments, and the line streams through `progress.at`;
 * - `progress`: `{ copies(), at }`, the files a job's tree needs for its filter (`{ from, at }`, local path and where the
 *   tree holds it) and where the filter itself is;
 * - `resultOf(raw, { cfg, role })`: `{ reply, record, error }` from `resultFile`'s text, `record` the job's usage
 *   record (tokens, `weightedTokens`, `costUsd`, `turns`, `terminalReason`, `budgetHit`, …) and `error` a reply that
 *   did no work;
 * - `timeoutMin(cfg)` and `reviewExpect(cfg)`: how long a job may run, and a reviewer's expected duration;
 * - `stdin`: true where `line` honors `stdin`, so a prompt too large for one argument (a preloaded review's) can go;
 * - `instructions`, the repository instructions file it loads on its own, and `coAuthor`, the `Co-Authored-By` value
 *   its commits carry: a brief's `{{instructions}}` and `{{coAuthor}}`;
 * - `limitResetOf(reply, now)`: when the usage limit an error reply reports resets (a Date), or null for none, so the
 *   job runs again then; and `meteredOf(record)`, whether a usage record shows the job ran metered rather than on plan usage;
 * - optionally `problemFor(cfg, stage)`, why the config cannot run `stage` on it ('' when it can), and
 *   `briefPath(cfg, brief)`, its own brief for `reviewer`, `matcher`, `fixer` or `repair` in place of the config's.
 */
import { claude } from './claude.mjs';
import { codex } from './codex.mjs';
import { STAGES, harnessNameOf, kindOf, settingOf, stageOf } from './stages.mjs';

const AGENTS = { claude, codex };
export { STAGES, kindOf, settingOf, stageOf };

/** The agent the config names for `stageOrRole` (a stage, or a dispatch role such as `review-A`); throws on a name no
 *  agent answers to. */
export const agentFor = (cfg, stageOrRole) => {
  const stage = stageOf(stageOrRole);
  const name = harnessNameOf(cfg, stage);
  const agent = Object.hasOwn(AGENTS, name) ? AGENTS[name] : undefined;
  if (!agent) throw new Error(`no agent named ${name} for ${stage} jobs (config \`agents.${stage}\`); known: ${Object.keys(AGENTS).join(', ')}`);
  return agent;
};

/** Every stage's agent, so a config naming an unknown one, or one it cannot run, fails before a run spends anything.
 *  A scan runs only on LM Studio; delves are checked by their sources (`requireSources`). */
export const requireAgents = (cfg) => {
  for (const key of Object.keys(cfg?.agents ?? {})) {
    if (key === 'delve') throw new Error('a delve reviews on its sources: name them in `saturate.sources` or `--sources`, not `agents.delve`');
    if (!STAGES.includes(key)) throw new Error(`no stage ${key} (config \`agents.${key}\`); stages: ${STAGES.join(', ')}`);
  }
  return requireStageAgents(cfg);
};

const requireStageAgents = (cfg) => STAGES.filter((s) => s !== 'delve').flatMap((stage) => {
  if (kindOf(stage) === 'scan') {
    if (harnessNameOf(cfg, stage) !== 'lmstudio') throw new Error(`scan runs only on lmstudio (config \`agents.${stage}\`)`);
    return [];
  }
  const agent = agentFor(cfg, stage);
  const problem = agent.problemFor?.(cfg, stage);
  if (problem) throw new Error(`${problem} (config \`agents.${stage}\`)`);
  return [agent];
});

const BRIEF_ROLE = { reviewer: 'review', matcher: 'match', fixer: 'fix', repair: 'repair', conflict: 'conflict', triage: 'triage' };

/** The brief template's path for `brief` (`reviewer`, `matcher`, `fixer`, `repair`, `conflict`): its agent's own, else the config's. */
export const briefPathFor = (cfg, brief) => briefAgentOf(cfg, brief).briefPath?.(cfg, brief) ?? cfg.briefPath(brief);

/** The agent that runs `brief`'s role (`reviewer`, `matcher`, `fixer`, `repair`, `conflict`). */
export const briefAgentOf = (cfg, brief) => agentFor(cfg, BRIEF_ROLE[brief] ?? 'fix');
